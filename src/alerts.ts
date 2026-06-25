// Outbound alerting. One channel for v1: a generic JSON webhook, which is
// Slack / Teams / Discord / PagerDuty-compatible. The URL is read from Settings
// (POST /api/settings) first, then falls back to the WEBHOOK_URL env var — so a
// containerized deploy can be configured without touching the UI. With neither
// set, alerts log to the console.
import db from './db.js';

export async function sendWebhook(text: string): Promise<void> {
  const row: any = db.prepare("SELECT value FROM settings WHERE key='webhook_url'").get();
  const url = (row && row.value) || process.env.WEBHOOK_URL;
  if (!url) {
    console.log('[alert]', text.replace(/[:*]/g, '').replace(/\s+/g, ' ').trim());
    return;
  }
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    });
  } catch (e: any) {
    console.error('[webhook] delivery failed:', e.message);
  }
}
