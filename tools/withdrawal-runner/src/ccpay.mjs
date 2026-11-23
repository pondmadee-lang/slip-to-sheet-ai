export async function fetchDailyClose(page, config, day) {
  await page.goto(`${config.ccpayBaseUrl}/reports/daily-close`, { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).pathname === '/login') {
    throw new Error('CCPay session expired. Log in again and refresh .auth/browser-state.json.');
  }

  const result = await page.evaluate(async ({ baseUrl, day, teamId }) => {
    const query = new URLSearchParams({ day, teamId });
    const response = await fetch(`${baseUrl}/api/v2/reports/daily-close?${query}`, {
      headers: { Accept: 'application/json' },
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  }, { baseUrl: config.ccpayBaseUrl, day, teamId: config.teamId });

  if (result.status === 401 || result.status === 403) {
    throw new Error(`CCPay authentication/permission failed (${result.status}). Refresh the saved session.`);
  }
  if (result.status !== 200 || !result.body?.data) {
    throw new Error(`CCPay daily-close request failed: ${JSON.stringify(result).slice(0, 1000)}`);
  }

  const data = result.body.data;
  if (data.day !== day) throw new Error(`CCPay returned day ${data.day}, expected ${day}`);
  if (data.teamId !== config.teamId) throw new Error(`CCPay returned unexpected team ${data.teamId}`);
  if (!Array.isArray(data.accounts) || !data.accounts.length) throw new Error(`No CCPay accounts for ${day}`);
  return data;
}
