import { ImageResponse } from "next/og";
import Logo from "@/components/Logo";

// Browsers and bookmark tools that ignore the SVG icon ask for /favicon.ico. They take a PNG under that name.
export const dynamic = "force-static";

export function GET() {
  const image = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#1e252b" }}>
        <Logo size={32} />
      </div>
    ),
    { width: 32, height: 32 },
  );
  image.headers.set("Cache-Control", "public, max-age=86400");
  return image;
}
