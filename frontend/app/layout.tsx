import type { Metadata } from "next";
import "@fontsource-variable/familjen-grotesk";
import "@fontsource-variable/literata";
import "@fontsource-variable/literata/wght-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Experts Debate",
  description: "Submit an idea. A panel of AI specialists debates it and returns a verdict.",
};

// Runs before paint, so a remembered theme never flashes the other one.
const THEME = `try{var t=localStorage.getItem("experts-debate:theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
        {children}
      </body>
    </html>
  );
}
