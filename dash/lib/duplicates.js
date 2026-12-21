// Duplicate check on IMEI/serial across all cards and the private log.
export function checkDuplicate(store, cardId, ident) {
  if (!ident) return null;
  const { cards, log } = store.findByIdentifier(ident, cardId);
  if (!cards.length && !log.length) return null;
  const hits = cards.map((c) => ({ card: c.id, status: c.status, title: c.fields?.model?.value || '', when: c.created_at }));
  return { ident, hits, logEntries: log.length, msg: `This ${ident.length === 15 ? 'IMEI' : 'serial'} is already in the log (${hits.length} card${hits.length === 1 ? '' : 's'}${log.length ? `, ${log.length} log entries` : ''}). It may be a duplicate drop, a relist, or a returned device.` };
}
