import { showAlert } from '../components/AppDialog';

/** Edit / Delete menu for a trip (a bottom sheet, the same on iOS and Android). */
export function showTripActionMenu({ tripName, onEdit, onDelete, agencyToggle }) {
  showAlert(tripName, undefined, [
    { text: 'Edit trip', onPress: onEdit },
    // Agencies only: an agency trip (customers' link, no budget) or a personal one.
    ...(agencyToggle ? [{ text: agencyToggle.text, onPress: agencyToggle.onPress }] : []),
    { text: 'Delete trip', style: 'destructive', onPress: onDelete },
    { text: 'Cancel', style: 'cancel' },
  ]);
}

/** Trip menu for someone who joined (not the owner): just "Leave trip". */
export function showMemberTripMenu({ tripName, onLeave }) {
  showAlert(tripName, undefined, [
    { text: 'Leave trip', icon: 'exit-outline', style: 'destructive', onPress: onLeave },
    { text: 'Cancel', style: 'cancel' },
  ], { sheet: true });
}

/** Confirm before leaving a trip. Calls `onConfirm` on "Leave". */
export function confirmLeaveTrip(tripName, onConfirm) {
  showAlert(
    `Leave "${tripName}"?`,
    "It's removed from your trips. Expenses you paid or shared stay on the trip. You'll need a new invite to rejoin.",
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave', style: 'destructive', hold: true, onPress: onConfirm },
    ]
  );
}

/** Confirm before permanently deleting a trip. Calls `onConfirm` on "Delete". */
export function confirmDeleteTrip(tripName, onConfirm) {
  showAlert(
    `Delete "${tripName}"?`,
    'This permanently removes the trip with its stops, saved places, expenses, checklist and itinerary for everyone on it. This can\'t be undone.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', hold: true, onPress: onConfirm },
    ]
  );
}

/**
 * The signed-in user's role on a trip: the server's `myRole`, or (for older
 * backends) their entry in the trip's member list.
 */
export function tripRole(trip, myUserId) {
  if (trip?.myRole) return String(trip.myRole).toLowerCase();
  const mine = (trip?.members || []).find((m) => myUserId && m.userId === myUserId);
  return (mine?.role || '').toLowerCase();
}
