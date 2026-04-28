import { render, screen, waitFor } from '@testing-library/react';
import App from './App';

test('renders marketing shell', async () => {
  render(<App />);
  await waitFor(() => {
    expect(screen.getByText(/One calm place for resident records/i)).toBeInTheDocument();
  });
});
