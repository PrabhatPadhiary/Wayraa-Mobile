/**
 * Where a trip notification opens the trip (push or bell, same rules):
 *  - itinerary changes: the Itinerary tab, on the day they were on ("day",
 *    yyyy-MM-dd) and at that part of it ("slot": morning / afternoon /
 *    evening / anytime), when the server sent them
 *  - expenses: the Budget tab, at that expense ("targetId")
 *  - places: Overview, Saved spots on that stop ("targetId" = the stop)
 *  - an announcement: Overview, the Announcements card
 *  - a poll: Overview, that poll ("targetId")
 *  - someone joined / left: Overview with the Travellers sheet open
 *  - a checklist reminder: the Checklist tab
 *  - anything else: Overview
 *
 * `openAt` changes on every tap, so a trip already on screen moves there too.
 * Older notifications (sent before the server added day / targetId) still
 * open the right tab, just without the exact spot.
 *
 * @param {{ type?: string, day?: string, slot?: string, targetId?: string }} data
 * @returns {{ initialTab?: string, initialDay?: string, initialSlot?: string,
 *   focus?: string, focusId?: string, openAt: number }}
 */
export function tripOpenParams(data) {
  const openAt = Date.now();
  const focusId = data?.targetId || undefined;
  switch (data?.type) {
    case 'itinerary':
      return {
        initialTab: 'itinerary',
        initialDay: /^\d{4}-\d{2}-\d{2}$/.test(data.day || '') ? data.day : undefined,
        initialSlot: data.slot || undefined,
        openAt,
      };
    case 'expenses':
      return { initialTab: 'budget', focus: 'expense', focusId, openAt };
    case 'places':
      return { initialTab: 'overview', focus: 'spots', focusId, openAt };
    case 'announcement':
      return { initialTab: 'overview', focus: 'announcements', openAt };
    case 'poll':
      return { initialTab: 'overview', focus: 'poll', focusId, openAt };
    case 'joined':
    case 'left':
    case 'customers_joined':
      return { initialTab: 'overview', focus: 'travellers', openAt };
    case 'reminder':
      return { initialTab: 'checklist', openAt };
    default:
      return { initialTab: undefined, openAt };
  }
}
