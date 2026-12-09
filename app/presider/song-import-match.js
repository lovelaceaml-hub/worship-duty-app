/* Conservative matching between OCR rows and the published song catalogue.
   An uncertain row stays visible for a person to check. */
const textKey = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

function numberKey(value) {
  const key = String(value || '').toLowerCase().replace(/\s+/g, '');
  const appendix = key.match(/^(?:appx?\.?)(\d+)$/);
  if (appendix) return 'a' + Number(appendix[1]);
  const number = key.match(/^(\d+)$/);
  return number ? String(Number(number[1])) : '';
}

function catalogNumber(song) { return numberKey(song.number || song.id); }

export function matchSongImportItems(items, songs) {
  return (items || []).map(item => {
    const sourceNumber = String(item.songNumber || '').trim();
    const sourceTitle = String(item.songTitle || '').trim();
    const wantedNumber = numberKey(sourceNumber);
    const wantedTitle = textKey(sourceTitle);
    const byNumber = wantedNumber ? songs.filter(song => catalogNumber(song) === wantedNumber) : [];
    const byTitle = wantedTitle ? songs.filter(song => textKey(song.title) === wantedTitle) : [];
    let song = null, status = 'unresolved', reason = '';
    if (byNumber.length > 1) {
      status = 'ambiguous'; reason = 'More than one catalog entry has this number.';
    } else if (byNumber.length === 1) {
      song = byNumber[0];
      if (wantedTitle && textKey(song.title) !== wantedTitle) {
        status = 'mismatch'; reason = 'The number matches, but the title differs from the catalog.';
      } else status = 'matched';
    } else if (byTitle.length > 1) {
      status = 'ambiguous'; reason = 'More than one catalog entry has this title.';
    } else if (byTitle.length === 1) {
      song = byTitle[0];
      status = sourceNumber ? 'mismatch' : 'matched';
      reason = sourceNumber ? 'The title matches, but the number differs from the catalog.' : '';
    } else {
      reason = sourceNumber && sourceTitle ? 'The number and title did not match the catalog.'
        : sourceTitle ? 'No catalog song has this title.'
          : sourceNumber ? 'No catalog song has this number.' : 'No song number or title was recognized.';
    }
    return {
      date: String(item.date || ''), service: String(item.service || ''),
      sourceNumber, sourceTitle, status, reason,
      songNumber: song ? song.number : '', songTitle: song ? song.title : ''
    };
  });
}

