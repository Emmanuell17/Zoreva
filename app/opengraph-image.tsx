import { ImageResponse } from "next/og";

export const alt = "Zoreva: know who's coming to work";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const ROWS = [
  { color: "#ffc93c", text: "#17153b", names: ["Aoife", "Mateusz", "Jonas", "Inès"] },
  { color: "#8fcdf6", text: "#17153b", names: ["Chiara", "Tomás", "Elif", "Chiara"] },
  { color: "#3d31a0", text: "#ffffff", names: ["Sanne", "Nikos", "Sanne", "Nikos"] },
];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: "#f4f4f9",
          color: "#17153b",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 36 }}>Zoreva</div>
          <div style={{ display: "flex", fontSize: 76, letterSpacing: -3, marginTop: 16 }}>
            Know who&apos;s coming to work.
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {ROWS.map((row) => (
            <div key={row.color} style={{ display: "flex", gap: 14 }}>
              {row.names.map((name, index) => (
                <div
                  key={index}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    width: 253,
                    height: 72,
                    paddingLeft: 24,
                    borderRadius: 10,
                    fontSize: 30,
                    background: row.color,
                    color: row.text,
                  }}
                >
                  {name}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
