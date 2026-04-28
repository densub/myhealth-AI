# TODOS

## P1 (Pre-Pilot — must complete before first real resident data)

### Post-death resident access policy
- **What:** Define what happens to family access when a resident dies. Recommended: 30-day read-only window, then access expires automatically. ConsentRecord needs a `status = "expired"` state alongside "active" and "revoked."
- **Why:** Without this, family loses access on the day of death with no warning. Unacceptable experience and potential legal exposure depending on state law.
- **How:** Legal decision + policy document + ConsentRecord model update + UI notification ("Access to [resident]'s records will expire in 30 days."). Review with HIPAA counsel during BAA process.
- **Effort:** S (1 day decision + implementation / CC: 1 hour)
- **Depends on:** BAA process, HIPAA counsel engagement

---

## P2 (Phase 2 — after first paying facility is live)

### Facility analytics dashboard
- **What:** Per-facility engagement dashboard visible to facility administrator. Metrics: % families who checked in this week, families with no activity in 7+ days, alert volume by category (BP alerts, fall alerts, etc.), appointment request volume.
- **Why:** Gives facility administrator proof of value and a reason to renew / expand. Reduces churn risk. Also surfaces "at-risk families" (the ones who aren't checking in) that the facility may want to proactively contact.
- **How:** Aggregate queries on Event + Conversation + ConsentRecord tables per facility. Simple React dashboard page. No new models needed.
- **Effort:** M (human ~2 weeks / CC: ~4 hours)
- **Depends on:** 3+ facilities live (to have meaningful data to display)
- **Priority:** Build at 3-facility milestone

### MatrixCare EHR integration
- **What:** Second EHR connector after PointClickCare. MatrixCare is used by mid-size assisted living facilities and covers a different market tier.
- **Why:** PointClickCare covers the top tier of facilities. MatrixCare expands addressable market significantly. The ingest_ehr.py architecture should be built with an adapter pattern from day 1 so adding a second connector is additive, not a rewrite.
- **How:** MatrixCare REST API (contact their partnership team). Implement as a second adapter in ingest_ehr.py alongside PointClickCare. Same polling / idempotency / error handling pattern.
- **Effort:** L (human ~6 weeks / CC: ~2 weeks)
- **Depends on:** First PointClickCare integration stable + first paying facility live
- **Priority:** Build at 3-facility milestone or sooner if pilot facility uses MatrixCare

### Native push notifications (Firebase FCM)
- **What:** Replace email alerts with native push notifications to family's phone. Falls, BP threshold triggers, missed medications arrive as phone notifications within minutes of the EHR event, not on next email send.
- **Why:** Email is good enough for Phase 1 but families check their phone 80x/day. Push closes the gap between event and family awareness dramatically.
- **How:** Firebase Cloud Messaging (FCM) + service worker for web push, or React Native app for native mobile.
- **Effort:** M (human ~2 weeks / CC: ~4 hours for web push; L for native mobile app)
- **Depends on:** Email alert pipeline stable + family feedback confirming email isn't sufficient
