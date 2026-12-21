# Own checkout plan (not built)

**Goal:** let buyers pay on the techshop site instead of eBay.

**Payments:** Stripe (or similar) Checkout. Turn on 3D Secure (SCA) for every card. Fees about 2.9% + $0.30, so cheaper than eBay's 13.6% but you lose eBay's buyer base and Money Back Guarantee.

**Delivery:** ship with tracking and **signature on delivery** for anything over a set value (suggest $300). Keep proof of delivery and photos of the sealed box and the IMEI. Insure each parcel.

**Fraud risks:** stolen cards and chargebacks (phones are a top target), reshipper addresses, "item not received" claims, swapped-device returns. Controls: 3D Secure liability shift, address match, order caps for new buyers, hold on first orders, IMEI recorded at pack time (the dash log already does this), photo of device in box.

**Cost:** processing fees, fraud tooling (Stripe Radar, small monthly), shipping insurance, a few days of build time, and chargeback losses.

**Needs from you:** a payment account in your business name, a return and refund policy, sales tax setup, a decision on signature threshold, and a go-ahead to build.
