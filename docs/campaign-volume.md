# Profit Guard · volume hurdle

After checking a campaign in [Profit Guard](/command-center), choose **Test campaign volume**. This is a separate what-if test, not a forecast of demand or a recommendation to run the campaign.

- **Units without campaign**: the volume you would assume at the current price in the same selling window. Profit Guard's **Planned units** is the proposed campaign quantity. The two need not be equal.
- **Campaign volume limit**: a manual upper limit on sale or fulfilment capacity for that window, up to 100,000 units. The tool does not read or reserve inventory. A plan above the entered limit is marked hypothetical; 0 is a known lack of capacity and is not treated as a launched campaign.
- **One-off campaign cost**: an extra total cost for this campaign only, not already in its per-unit inputs. The contribution totals after launch deduct it once, including the table's planned and limit quantities.
- **Extra stress cost / unit**: an adverse cost on every campaign unit, beyond the base assumptions. Use an evidenced amount or an explicit sensitivity assumption. Commission and return reserve are already counted by the Guard rules; don't subtract them twice. Blank fields are unknown. Enter 0 only if appropriate.

## Read the result

The goal is the greater of zero and the modeled no-campaign total (`current contribution per unit × units without campaign`). Base uses the checked Guard unit contribution; stress subtracts the entered extra cost. For each, find the first **positive whole** quantity whose contribution after the one-off cost meets the goal. Cash amounts are exact integer kuruş. No extra volume can fix a negative unit contribution; zero unit contribution can reach a zero goal only with zero additional one-off cost. A quantity can be mathematically possible but above the manual limit or the 100,000-unit model limit. The **at limit** column assumes all those units sell and is not a sales estimate.

The unit margin target remains separate: enough volume does not cure a unit margin below target. The test assumes every campaign unit sells at the proposed price, with no change to other price terms. It does not estimate elasticity, return frequency, continued full-price sales, cannibalization, taxes not entered, or lifetime value.

**Download volume check CSV** includes both sets of assumptions, the separate results, the source mode and any ledger-backed cost context used. The test and download run in the browser; only the existing, explicitly approved **Add to Daily Command** flow pins the original Guard assumptions. The volume test is not part of that pin. Check outputs clear when their inputs change; an older Guard basis cannot be newly volume-tested or exported until the campaign is checked again. There is no new API, storage, schema, price update or stock mutation.

## Synthetic check

The default Guard example at **₺750** has **−₺42/unit**; a larger quantity increases the modeled loss. For a positive test, change **Campaign price / unit** to **900**, keep the other Guard fields (planned **40** units), and choose **Check campaign → Test campaign volume → Use synthetic volume inputs → Check required volume**. At current price × 40 units, the no-campaign total is **₺6,520**. With a **₺250** one-off cost and **₺10** added stress cost/unit, the base needs **84 units** (₺81/unit) and stress needs **96 units** (₺71/unit). At the **90-unit** limit, the base is **₺520 above** the goal and stress is **₺380 below**. The base unit margin is still below the stated 10% target. None of these modeled amounts are observed sales or receipts.

## Reverse the check: price at a fixed quantity

After a volume check with a positive limit, choose **Find minimum campaign price**. Enter a positive whole quantity up to the checked volume limit and your highest acceptable **after-discount** unit price. **Use the 90-unit limit** in the example explicitly assumes that all 90 units sell; the tool does not pick a quantity or infer demand. The checked campaign price and quantity stay unchanged. The no-campaign contribution benchmark, one-off cost, return reserve, commission and extra stress cost carry over from the checked volume basis.

For **base** and **stress**, the trial reports two different answers:

1. **First price for contribution goal**. With fixed quantity `q`, total contribution after the one-off cost must reach the checked nonnegative goal. Before the one-off cost, each unit needs at least `ceil((goal + one-off cost) / q)` kuruş of contribution. The first price covers that amount and all per-unit costs after the same rounded commission and reserve.
2. **First price for goal + unit margin**. At that same quantity, also require the checked unit margin target. Unit margin includes the extra cost in stress but does not allocate the one-off cost per unit. A stress price meeting both checks also meets both in base. The unit margin is tested at exact kuruş points because rounding can make a nearby higher price miss the target. Do not assume all prices above the first one qualify.

The result separates an exact price **above your ceiling** from **not reachable within the price model** (up to ₺1,000,000 per unit). The checked price and ceiling totals at the entered quantity are shown for context. A zero limit has no fixed-quantity trial. Changing a price-trial field clears only that result. Editing the volume or Guard assumptions clears the dependent trial; a stale ledger or recorded cost basis blocks new checks and downloads. **Download price check CSV** includes the full checked assumptions, fixed quantity, ceiling, both kinds of threshold and comparison totals. It is local, labeled synthetic/private, and is not the Daily Command pin. Nothing here modifies listed prices, stock, demand, ledger records or tasks.

**Example:** Keep the ₺900 campaign above, use **90 units** and enter a **₺920** ceiling. The stress contribution goal alone needs **₺905.16** per unit. At that same volume the stress price for both the contribution and the 10% unit margin is **₺926.40**, **₺6.40 over** the ceiling. At ₺920 the modeled stress contribution after setup is **₺7,616**, above the ₺6,520 goal, but its unit margin is still below 10%. These inputs and prices are synthetic assumptions, not a pricing recommendation.
