// Simple switches. Cash shifts (open/close the drawer with counted cash) are OFF for now:
// money starts at zero, and all cash is moved to the bank at the end of each day.
// Set shifts to true to bring the Open/Close shift screens back.
// editRecords: Edit button on Expenses and Income rows. Turn on only after the new Firestore rules (expenses/income update) are published.
export const FEATURES = { shifts: false, editRecords: false };
