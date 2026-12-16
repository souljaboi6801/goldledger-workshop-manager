const STAGES = ["Receiving", "Pending", "Processing", "Completed", "Delivery"];

// A made-up bill. The bars are drawn to scale: finished weight + wastage - weight received = due.
const RECEIVED = 21.63;
const FINISHED = 23;
const WASTAGE = 0.46;
const TOTAL = FINISHED + WASTAGE;
const DUE = TOTAL - RECEIVED;

const grams = (v: number) => `${v.toFixed(3)} g`;

function Bar({ label, value, parts }: { label: string; value: number; parts: [number, string][] }) {
  return (
    <div>
      <div className="flex justify-between text-base font-medium">
        <span>{label}</span>
        <span className="font-semibold tabular-nums">{grams(value)}</span>
      </div>
      <div className="mt-2 flex gap-[3px]">
        {parts.map(([size, colour]) => (
          <div key={colour} className={`h-4 rounded-[3px] ${colour}`} style={{ flexGrow: size, flexBasis: 0 }} />
        ))}
      </div>
    </div>
  );
}

/** The left half of the login page: what the app does, shown with one sample order. */
export function LoginShowcase() {
  return (
    <div className="hidden flex-col justify-between gap-12 bg-brand-deep p-12 text-white lg:flex xl:p-16">
      <p className="text-2xl font-semibold">GoldLedger</p>

      <div
        role="img"
        aria-label={`Sample order at the Delivery stage. The customer owes the shop ${grams(DUE)}.`}
        className="w-full max-w-[616px] rounded-[20px] bg-brand-card p-9 shadow-[0_24px_56px_-8px_rgba(0,0,0,0.35)]"
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[28px] font-semibold leading-8">Chain</p>
            <p className="text-brand-mist">{process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works"}</p>
          </div>
          <span className="rounded-full bg-brand-mid px-4 py-2 font-semibold leading-5">Token 81</span>
        </div>

        <div className="mt-8 grid grid-cols-5 gap-1.5">
          {STAGES.map((stage, i) => {
            const current = i === STAGES.length - 1;
            return (
              <div key={stage}>
                <div className={`h-1.5 rounded-full ${current ? "bg-gold-bright" : "bg-brand-mist"}`} />
                <p className={`mt-2 text-sm ${current ? "font-semibold text-gold-bright" : "text-brand-mist"}`}>{stage}</p>
              </div>
            );
          })}
        </div>

        <p className="mt-8 text-[17px] text-brand-mist">Customer owes the shop</p>
        <p className="text-[72px] font-semibold leading-[1.05] text-gold-bright xl:text-[88px]">{grams(DUE)}</p>

        <div className="mt-8 space-y-4">
          <Bar label="Weight received" value={RECEIVED} parts={[[RECEIVED, "bg-brand-mist"], [DUE, "bg-gold-bright"]]} />
          <Bar label="Finished weight and wastage" value={TOTAL} parts={[[FINISHED, "bg-brand-mist"], [WASTAGE, "bg-brand-mid"]]} />
        </div>
      </div>

      <p className="max-w-[560px] text-[30px] font-medium leading-[1.3]">
        Every gram from receiving to delivery, on one bill.
      </p>
    </div>
  );
}
