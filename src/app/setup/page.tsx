import { getAdsterraConfig } from "@/lib/ad-config";

export default function SetupPage() {
  const config = getAdsterraConfig();

  const rows = [
    {
      envKey: "NEXT_PUBLIC_ADSTERRA_VAST_TAG_URL",
      name: "Adsterra VAST Tag URL",
      configured: config.hasLiveVast,
    },
    {
      envKey: "NEXT_PUBLIC_ADSTERRA_POPUNDER_SCRIPT_URL",
      name: "Adsterra Popunder Script URL",
      configured: config.hasLivePopunder,
    },
    {
      envKey: "NEXT_PUBLIC_ADSTERRA_SOCIAL_BAR_SCRIPT_URL",
      name: "Adsterra Social Bar Script URL",
      configured: config.hasLiveSocialBar,
    },
    {
      envKey: "NEXT_PUBLIC_ADSTERRA_BANNER_SCRIPT_URL",
      name: "Adsterra Banner 1 Script URL",
      configured: config.hasLiveBanner,
    },
    {
      envKey: "NEXT_PUBLIC_ADSTERRA_BANNER_2_SCRIPT_URL",
      name: "Adsterra Banner 2 Script URL (Optional Dedicated Key)",
      configured: config.hasLiveBanner2,
    },
    {
      envKey: "NEXT_PUBLIC_ADSTERRA_BANNER_3_SCRIPT_URL",
      name: "Adsterra Banner 3 Script URL (Optional Dedicated Key)",
      configured: config.hasLiveBanner3,
    },
    {
      envKey: "NEXT_PUBLIC_ADSTERRA_DIRECT_LINK_URL",
      name: "Adsterra Direct Link Fallback URL",
      configured: config.hasDirectLink,
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6">
      <div className="neu-surface rounded-3xl p-5">
        <h1 className="text-2xl font-black text-slate-800">
          Adsterra Setup
        </h1>
      </div>

      <div className="space-y-3.5">
        {rows.map((row) => (
          <div key={row.envKey} className="neu-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-slate-800">
                {row.name}
              </div>
              <span
                className={`font-mono text-xs font-bold ${
                  row.configured ? "text-emerald-600" : "text-amber-600"
                }`}
              >
                {row.configured ? "Configured" : "Demo"}
              </span>
            </div>
            <code className="neu-inset mt-2.5 block rounded-xl px-3.5 py-2 font-mono text-xs text-slate-700">
              {row.envKey}
            </code>
          </div>
        ))}
      </div>
    </div>
  );
}
