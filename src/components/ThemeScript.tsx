// Inline script that runs before paint to avoid theme flash.
export function ThemeScript() {
  const code = `
    try {
      var t = localStorage.getItem('theme') || 'dark';
      if (t === 'dark') document.documentElement.classList.add('dark');
    } catch (e) {}
  `;
  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}
