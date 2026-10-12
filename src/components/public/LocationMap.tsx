import { toPersianDigits } from "@/lib/format";

interface Props {
  lat: number;
  lng: number;
  phone: string;
  address: string;
}

export function LocationMap({ lat, lng, phone, address }: Props) {
  // Neshan web-map embed (Iranian map service — fast & accessible inside Iran).
  const neshanEmbed = "https://neshan.org/maps/iframe/places/d9d9bf01219f008a293c416fe765eecd#c35.703-51.405-21z-0p/35.70336857630835/51.40507550978591";
  const neshanOpen = `https://neshan.org/maps/@${lat},${lng},16z`;
  const baladOpen = `https://balad.ir/location?latitude=${lat}&longitude=${lng}`;

  return (
    <div className="grid lg:grid-cols-2 gap-6 items-stretch">
      <div className="card overflow-hidden min-h-[300px]">
        <iframe
          title="map-iframe"
          src={neshanEmbed}
          width="450"
          height="300"
          allowFullScreen
          className="w-full h-full min-h-[300px] border-0"
          loading="lazy"
        />
      </div>

      <div className="card p-6 flex flex-col gap-4">
        <div>
          <div className="text-sm text-fg-muted mb-1">آدرس</div>
          <div className="font-medium text-lg">{address || "—"}</div>
        </div>

        <div>
          <div className="text-sm text-fg-muted mb-1">تلفن تماس</div>
          <a href={`tel:${phone}`} className="font-bold text-xl text-brand dir-ltr inline-block">
            {toPersianDigits(phone)}
          </a>
        </div>

        <div>
          <div className="text-sm text-fg-muted mb-1">موقعیت جغرافیایی</div>
          <div className="font-mono text-sm dir-ltr">{lat.toFixed(5)}, {lng.toFixed(5)}</div>
        </div>

        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          <a href={`tel:${phone}`} className="btn-success flex-1 min-w-[120px]">📞 تماس</a>
          <a href={neshanOpen} target="_blank" rel="noopener" className="btn-secondary flex-1 min-w-[120px]">مسیریابی نشان</a>
          <a href={baladOpen} target="_blank" rel="noopener" className="btn-secondary flex-1 min-w-[120px]">مسیریابی بلد</a>
        </div>
      </div>
    </div>
  );
}
