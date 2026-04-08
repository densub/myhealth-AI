import os
from dotenv import load_dotenv
import fitz            # PyMuPDF
import pytesseract
from PIL import Image
import tiktoken
from openai import OpenAI
import chromadb
from tinydb import TinyDB
import json
import uuid
from datetime import datetime

# Load env vars
load_dotenv()
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")

# Initialize clients
openai = OpenAI(api_key=OPENAI_API_KEY)
chroma = chromadb.PersistentClient(path="./chroma_db")
collection = chroma.get_or_create_collection(name="health_records")
timeline_db = TinyDB("timeline.json")

def extract_text(path: str) -> str:
    ext = path.lower().split('.')[-1]
    if ext == 'pdf':
        text = ''
        doc = fitz.open(path)
        for page in doc:
            pix = page.get_pixmap()
            img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            text += pytesseract.image_to_string(img)
        return text
    elif ext == 'docx':
        from docx import Document
        doc = Document(path)
        return "\n".join(p.text for p in doc.paragraphs)
    else:
        with open(path, 'r', encoding='utf-8') as f:
            return f.read()

def extract_date_and_topic(text: str, filename: str) -> dict:
    """Extract date and generate topic from document content using AI"""
    # Take first 2000 characters for better context
    content = text[:2000] if len(text) > 2000 else text
    
    prompt = f"""
    Analyze this medical document and extract:
    1. The date of the medical event/visit (NOT the report generation date)
    2. A clear, concise topic describing what happened

    Document content:
    {content}

    Return your response as a JSON object with this exact format:
    {{
        "date": "YYYY-MM-DD",
        "topic": "Brief description (2-5 words)"
    }}

    Guidelines:
    - For dates: Look for appointment dates, visit dates, procedure dates, test dates
    - If multiple dates exist, use the primary medical event date
    - If no clear date is found, use "unknown"
    - For topic: Be specific but concise (e.g., "Annual Physical Exam", "Blood Test Results", "Cardiology Consultation", "Emergency Room Visit", "MRI Brain Scan")
    - Focus on the medical event, not administrative details

    Examples of good topics:
    - "Annual Physical Exam"
    - "Blood Pressure Check"
    - "Diabetes Follow-up"
    - "Chest X-Ray"
    - "Emergency Room Visit"
    - "Prescription Refill"
    - "Specialist Consultation"

    Return only the JSON, nothing else:
    """
    
    try:
        response = openai.chat.completions.create(
            model="gpt-3.5-turbo",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=100,
            temperature=0.1
        )
        
        result = json.loads(response.choices[0].message.content.strip())
        
        # Validate the result
        if "date" not in result or "topic" not in result:
            raise ValueError("Missing required fields")
            
        # Convert date to YYYYMMDD format for consistency
        if result["date"] != "unknown":
            try:
                parsed_date = datetime.strptime(result["date"], "%Y-%m-%d")
                result["date"] = parsed_date.strftime("%Y%m%d")
            except:
                result["date"] = "unknown"
        
        return result
        
    except Exception as e:
        print(f"Error extracting date/topic for {filename}: {e}")
        
        # Fallback: try simpler extraction
        fallback_prompt = f"""
        What type of medical document is this? Respond with just 2-4 words describing the medical event.
        
        Content: {content[:500]}
        
        Examples: "Physical Exam", "Lab Results", "Doctor Visit", "Prescription", "Test Results"
        """
        
        try:
            fallback_response = openai.chat.completions.create(
                model="gpt-3.5-turbo",
                messages=[{"role": "user", "content": fallback_prompt}],
                max_tokens=20,
                temperature=0.1
            )
            topic = fallback_response.choices[0].message.content.strip().strip('"')
        except:
            topic = "Medical Record"
        
        return {
            "date": "unknown",
            "topic": topic
        }

# Tokenizer for chunking
enc = tiktoken.encoding_for_model("text-embedding-3-small")

def chunk_text(text: str, max_tokens=500, overlap=50):
    tokens = enc.encode(text)
    chunks = []
    start = 0
    while start < len(tokens):
        end = start + max_tokens
        chunk = enc.decode(tokens[start:end])
        chunks.append(chunk)
        start += max_tokens - overlap
    return chunks

# Clear existing data
timeline_db.truncate()
print("Cleared existing timeline data")

# Ingest all files in folder
DATA_DIR = "./records"
for fname in os.listdir(DATA_DIR):
    if fname.startswith('.'):  # Skip hidden files
        continue
        
    print(f"\nProcessing: {fname}")
    path = os.path.join(DATA_DIR, fname)
    text = extract_text(path)
    
    if not text.strip():
        print(f"  ⚠️  No text extracted from {fname}, skipping...")
        continue
    
    # Extract date and topic using AI
    print(f"  🤖 Analyzing content...")
    extracted_info = extract_date_and_topic(text, fname)
    
    date = extracted_info["date"]
    topic = extracted_info["topic"]
    
    print(f"  📅 Date: {date}")
    print(f"  📋 Topic: {topic}")
    
    # Generate unique event ID
    event_id = str(uuid.uuid4())
    
    # Record timeline with extracted information
    timeline_db.insert({
        "event_id": event_id,
        "date": date,
        "summary": topic,
        "source_file": fname  # Keep for debugging, not shown to user
    })
    
    # Chunk + embed + index
    print(f"  🔗 Creating embeddings...")
    for idx, chunk in enumerate(chunk_text(text)):
        resp = openai.embeddings.create(
            model="text-embedding-3-small",
            input=chunk
        )
        vec = resp.data[0].embedding
        
        # Use unique id per chunk
        chunk_id = f"{event_id}-{idx}"
        collection.add(
            ids=[chunk_id],
            documents=[chunk],
            embeddings=[vec],
            metadatas={
                "event_id": event_id, 
                "date": date, 
                "summary": topic,
                "source_file": fname
            }
        )
    print(f"  ✅ Completed: {topic}")

print(f"\n🎉 Ingestion complete! Processed documents with intelligent extraction.")