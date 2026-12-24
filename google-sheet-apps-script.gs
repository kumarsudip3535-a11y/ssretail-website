/**
 * Paste this into your Google Sheet: Extensions → Apps Script → replace everything → Save.
 * Then Deploy → New deployment → type "Web app" → Execute as: Me → Who has access: Anyone → Deploy.
 * Copy the Web app URL and add it in Cloudflare as the Secret SHEET_WEBHOOK_URL.
 * Every new WhatsApp lead is added as a row (columns are created automatically).
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var data = JSON.parse(e.postData.contents);
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Leads') ||
                SpreadsheetApp.getActiveSpreadsheet().insertSheet('Leads');
    var headers = sheet.getLastRow() ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] : [];
    Object.keys(data).forEach(function (k) {
      if (headers.indexOf(k) === -1) { headers.push(k); sheet.getRange(1, headers.length).setValue(k).setFontWeight('bold'); }
    });
    sheet.appendRow(headers.map(function (h) { return data[h] !== undefined ? data[h] : ''; }));
    return ContentService.createTextOutput('ok');
  } finally {
    lock.releaseLock();
  }
}
