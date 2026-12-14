// Regression test for the "No Next Check-in" banner inside Check-In Alerts
// (the sidebar bell panel). Every existing check-in-due feature
// (renderAlerts(), the dashboard stat card, the ticker) silently skips a VA
// the instant its nextCheckin is blank, so an account that's simply never
// had one scheduled never surfaced anywhere as needing attention. This
// banner fills that gap: it counts VAs with no nextCheckin AND no sign of
// activity (their latest Client Notes/Records entry, or Start Date if
// they've never had one logged) in at least 90 days, is clickable, and
// opens a filterable (by Account Manager/POC) drill-down table. Verifies:
// the count only includes genuinely stale accounts (excludes a VA with a
// nextCheckin already set, a VA onboarded recently, and a Terminated/
// Resigned VA), the modal's filter narrows the list, and a row click
// navigates to that agency.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      // Relative to today, not fixed dates: the 90-day rule is measured from
      // now, so hardcoded 'recent' dates (Sept 2026) aged past 90 days and
      // started failing this test in December even though the app was right.
      const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      store.agency = [
        { id: 'ag1', agency: 'Stale Insurance Co', status: 'Active', poc: 'Alicia' },
        { id: 'ag2', agency: 'Fresh Insurance Co', status: 'Active', poc: 'Karla' },
        { id: 'ag3', agency: 'Contacted Insurance Co', status: 'Active', poc: 'Alicia' },
      ];
      store.vas = [
        // Genuinely stale: no nextCheckin, started well over 90 days ago, never contacted.
        { id: 'va1', agency_id: 'ag1', name: 'Stale VA', startDate: '2025-01-01', nextCheckin: '' },
        // Has a nextCheckin scheduled — must NOT count, no matter how old.
        { id: 'va2', agency_id: 'ag2', name: 'Has Next Checkin VA', startDate: '2024-01-01', nextCheckin: '2026-09-25' },
        // Onboarded recently — under 90 days, must NOT count yet.
        { id: 'va3', agency_id: 'ag2', name: 'Recently Onboarded VA', startDate: daysAgo(30), nextCheckin: '' },
        // No nextCheckin, started long ago, but Terminated — off the active roster, must NOT count.
        { id: 'va4', agency_id: 'ag1', name: 'Terminated VA', startDate: '2024-01-01', nextCheckin: '', retention: 'Terminated' },
        // No nextCheckin, started long ago, but contacted 10 days ago (Client Notes/Records) — must NOT count, recently active.
        { id: 'va5', agency_id: 'ag3', name: 'Recently Contacted VA', startDate: '2024-01-01', nextCheckin: '' },
        // No nextCheckin, different POC, also genuinely stale — used for the filter check below.
        { id: 'va6', agency_id: 'ag3', name: 'Also Stale VA', startDate: '2024-01-01', nextCheckin: '' },
      ];
      store.notes = [
        { id: 'n1', agency: 'Contacted Insurance Co', va: 'Recently Contacted VA', date: daysAgo(10), checkinType: 'Other Meetings', status: '' },
      ];
      tab = 'agency';
      refreshUI();
    });
    await page.waitForTimeout(300);

    const bannerCount = await page.evaluate(() => document.getElementById('staleCheckinCount').textContent.trim());
    assert(bannerCount === '2', 'Expected exactly 2 genuinely stale accounts (Stale VA + Also Stale VA), got: ' + bannerCount);
    const noun = await page.evaluate(() => document.getElementById('staleCheckinNoun').textContent.trim());
    assert(noun === 'accounts', 'Expected plural "accounts" for a count of 2, got: ' + noun);

    // Open the drill-down modal.
    await page.evaluate(() => openSidebar());
    await page.click('#staleCheckinBanner');
    await page.waitForTimeout(200);
    let modalState = await page.evaluate(() => ({
      open: document.getElementById('repModal').classList.contains('open'),
      title: document.getElementById('repModalTitle').textContent.trim(),
      rowNames: Array.from(document.querySelectorAll('#repModalBody tbody tr td.primary')).map(td => td.parentElement.querySelectorAll('td')[1].textContent.trim()),
      rowCount: document.querySelectorAll('#repModalBody tbody tr').length,
    }));
    assert(modalState.open, 'Expected the modal to open after clicking the banner');
    assert(modalState.title.includes('No Next Check-in'), 'Expected the modal title to describe the alert, got: ' + modalState.title);
    assert(modalState.rowCount === 2, 'Expected 2 rows in the unfiltered drill-down, got: ' + modalState.rowCount);
    assert(modalState.rowNames.includes('Stale VA') && modalState.rowNames.includes('Also Stale VA'), 'Expected both genuinely stale VAs listed, got: ' + modalState.rowNames.join(','));
    assert(!modalState.rowNames.includes('Has Next Checkin VA') && !modalState.rowNames.includes('Recently Onboarded VA') && !modalState.rowNames.includes('Terminated VA') && !modalState.rowNames.includes('Recently Contacted VA'), 'Expected excluded VAs to not appear, got: ' + modalState.rowNames.join(','));

    // Filter by Account Manager/POC narrows the list (Alicia owns both
    // ag1/Stale VA and ag3/Also Stale VA — filtering to Alicia keeps both;
    // this also proves the filter reads real POC values, not a hardcoded list).
    await page.selectOption('#staleCheckinPocSel', 'Alicia');
    await page.waitForTimeout(150);
    let filteredNames = await page.evaluate(() => Array.from(document.querySelectorAll('#repModalBody tbody tr td.primary')).map(td => td.parentElement.querySelectorAll('td')[1].textContent.trim()));
    assert(filteredNames.length === 2 && filteredNames.includes('Stale VA') && filteredNames.includes('Also Stale VA'), 'Expected filtering by Alicia to keep both her stale VAs, got: ' + filteredNames.join(','));

    await page.selectOption('#staleCheckinPocSel', 'Karla');
    await page.waitForTimeout(150);
    const emptyState = await page.evaluate(() => document.querySelectorAll('#repModalBody tbody tr').length);
    assert(emptyState === 0, 'Expected filtering by a POC with no stale accounts to show none, got rows: ' + emptyState);

    // Clicking a row navigates to that agency.
    await page.selectOption('#staleCheckinPocSel', '');
    await page.waitForTimeout(150);
    await page.click('[data-stale-agency="ag1"]');
    await page.waitForTimeout(300);
    modalState = await page.evaluate(() => ({
      modalOpen: document.getElementById('repModal').classList.contains('open'),
      expanded: expandedAgencies.has('ag1'),
    }));
    assert(!modalState.modalOpen, 'Expected the modal to close after clicking a row');
    assert(modalState.expanded, 'Expected clicking the row to expand/navigate to that agency');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
