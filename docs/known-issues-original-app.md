# Known issues in the original app

## Priority for the live app

**Fix in gold-due-app before the client restarts the live app.** In this order:

1. **Open sign-up:** public sign-up must be switched off in Supabase Auth.
2. **Missing RLS** on `LoginOtp`, `due_payments`, `gold_rate_history` and `activity_logs`.
3. **Authenticated-role access to business tables:** any logged-in Supabase user can read and
   change them directly, without the app and without 2FA.
4. **The two multi-item bill bugs:** Add Weight on a non-primary item, and deleting the primary
   item (sections 1 and 2 below).

Items 2 and 3 come from the RLS file in the original repo. The live project itself was not
checked, because this project never connects to it.

## Details of the bill bugs

Bugs found while porting the Next.js API to Python. The live app still has them. The Python
version fixes them (Phases 4 and 5), with tests that show the old and the new result.

Status: found by reading the code, not yet reproduced on a running app.

Background: the items of a multi-item bill are separate `orders` rows with the same `billNo`
and `tokenNo`. Every row stores the same given weight. The bill's due lives only on the
**primary row** (lowest id); the other rows store 0.

## 1. Add Weight on an item that is not the primary row

**Where:** `app/api/orders/[id]/add-weight/route.ts`. It changes only the row that was clicked.

**What goes wrong**
- *Before completion:* the extra gold goes on the clicked row, but `complete-batch` reads the
  given weight from the primary row (`siblings[0].weight`). The extra gold is ignored and the
  customer is charged too much.
- *After completion:* the customer's `totalDue` goes down correctly, but the payment is linked
  to the clicked row. The bill's due is read from the primary row and its payments, so the bill
  still shows the old due. The bills no longer add up to the customer's total.

**How to reproduce (before completion)**
1. Create a bill with 2 items and a given weight of 10.000 g.
2. Edit Orders → pick the **second** item → Add Weight 2.000 g.
3. Complete both items together: finished weight 11.500 g, wastage 0.500 g.
4. Due shown: **+2.000 g** (12 − 10). Correct: **0.000 g** (12 − 12).

**How to reproduce (after completion)**
1. Complete a 2-item bill so the customer owes 3.000 g on it.
2. Edit Orders → pick the **second** item → Add Weight 1.000 g.
3. The customer's total drops by 1.000 g, but the bill still shows **3.000 g**.
   Correct: **2.000 g**.

**The fix:** treat the added gold as belonging to the bill. Add it to the weight of every row of
the bill, and link the payment to the primary row.

## 2. Deleting the primary item of a completed multi-item bill

**Where:** `app/api/orders/[id]/route.ts`, `DELETE`.

**What goes wrong:** the primary row holds the due of the whole bill. Deleting it takes the whole
bill's due off the customer's total and deletes the bill's payments, although the other items
still exist. The next row becomes the primary, stores 0, and the bill shows "Clear".

**How to reproduce**
1. Complete a 2-item bill so the customer owes 3.000 g on it.
2. Edit Orders → Completed → delete the **first** item.
3. The customer's total drops by 3.000 g and the bill shows **Clear**.
   Correct: the remaining item's bill still shows **3.000 g**.

**The fix:** if other items remain, move the bill's figures (balance, original balance, gold
returned flag, finished weight, wastage, total weight) and its payments to the next-lowest row
and leave `totalDue` alone. The items are weighed together, so one item's share of the due is not
known. Deleting the **last** item of a bill still removes its due, as today.

**Related case:** a batch's finished weight is stored on that batch's lowest row. Deleting that
row before the bill is finished loses the weight, so the final due is too low. The same fix
covers it.
