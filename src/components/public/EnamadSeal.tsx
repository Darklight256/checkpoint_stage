// Enamad (اینماد) trust seal. Renders the exact markup Enamad expects so their
// verification crawler can detect the logo + link. The `code` attribute and
// referrerpolicy must be preserved verbatim → injected as raw HTML.
export function EnamadSeal({ id, code }: { id: string; code: string }) {
  if (!id || !code) return null;
  const html = `<a referrerpolicy='origin' target='_blank' href='https://trustseal.enamad.ir/?id=${id}&Code=${code}'><img referrerpolicy='origin' src='https://trustseal.enamad.ir/logo.aspx?id=${id}&Code=${code}' alt='نماد اعتماد الکترونیکی' style='cursor:pointer;max-height:90px' code='${code}'></a>`;
  return <div className="enamad" dangerouslySetInnerHTML={{ __html: html }} />;
}
