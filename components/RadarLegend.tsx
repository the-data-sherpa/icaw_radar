// Sampled at whole dBZ and kft. IEM composite_n0q and composite_eet lookup tables:
// https://mesonet.agron.iastate.edu/GIS/rasters.php?rid=2 and ?rid=9
const reflectivity =
  "#85718f,#86738d,#87768b,#897987,#8a7b85,#8b7e84,#8d8180,#8e837e,#8f857c,#918879,#928b77,#969153,#9b975b,#a09d64,#a5a36d,#aaa976,#b0af7e,#b7b88c,#bdbe94,#c2c49d,#c7caa6,#ccd0af,#cfd2b4,#c6c9b4,#c0c4b4,#b9beb4,#b3b9b4,#adb3b4,#a4abb4,#9da5b4,#97a0b4,#919ab4,#9098b4,#8892b2,#7c89af,#7483ac,#6c7daa,#6376a8,#5b70a6,#4f67a2,#4761a0,#415b9e,#4568a6,#4a76ae,#4f84b6,#5699c3,#5ba6cb,#60b4d4,#65c2dc,#6ad0e4,#68d6d7,#52d6a2,#43d67e,#35d65b,#11d117,#10c816,#0fbc15,#0eb314,#0eab13,#0da212,#0c9911,#0c9110,#0b840e,#0a7c0d,#09730c,#096b0b,#08620a,#327308,#5b8807,#849d06,#adb205,#d6c704,#ffe200,#ffd300,#ffc900,#ffc000,#ffb600,#ffac00,#ffa200,#ff9400,#ff8a00,#ff8000,#f80000,#ea0000,#d50000,#c60000,#b80000,#aa0000,#9b0000,#8d0000,#780000,#ffffff,#ffeaff,#ffd4ff,#ffbeff,#ff9dff,#ff75ff,#f960fa,#f34bf4,#ed36ef,#e720e9,#b200ff,#a400f7,#9300ef,#8300e8,#7200dd,#05ecf0,#05eaf0,#05dce0,#05cdd0,#04bdc0,#04bbc0,#04adb0,#049da0,#038e90,#038c90,#037d80,#036e70,#025f60,#024f50,#024d50,#023e40,#013030,#012020,#011e20,#3a66b5,#3a64b5,#3a62b5";
const echoTops =
  "#000000,#5f73a7,#576da4,#4f67a2,#4761a0,#415b9e,#4568a6,#4a76ae,#4f84b6,#5492bf,#599fc7,#5eadcf,#62bbd8,#67c9e0,#6fd6e8,#61d6c5,#52d6a2,#43d67e,#35d65b,#11d117,#10c816,#0fc015,#0fb714,#0eaf13,#0da612,#0d9e11,#0c9510,#0b8d0f,#0b840e,#0a7c0d,#09730c,#096b0b,#08620a,#1d6809,#467d08,#6f9207,#98a806,#c1bd05,#ead204,#ffdd00,#ffd300,#ffc900,#ffc000,#ffb600,#ffac00,#ffa200,#ff9900,#ff8f00,#ff8500,#ff0000,#f10000,#e30000,#d50000,#c60000,#b80000,#aa0000,#9b0000,#8d0000,#7f0000,#710000,#fff5ff,#ffdfff,#ffc9ff,#ffb3ff,#ff9dff,#ff75ff,#f960fa,#f34bf4,#ed36ef,#e720e9,#e10be3";

export function RadarLegend({ echo = false }: { echo?: boolean }) {
  const ticks = echo
    ? [0, 10, 20, 30, 40, 50, 60, 70]
    : [-32, -10, 10, 30, 50, 70, 95];
  const title = echo ? "Echo Tops (kft)" : "Reflectivity (dBZ)";
  return (
    <div class="radar-legend">
      <div class="radar-legend-title">{title}</div>
      <div
        class="radar-legend-bar"
        style={{
          background: `linear-gradient(to right, ${
            echo ? echoTops : reflectivity
          })`,
        }}
      />
      <div class="radar-legend-labels">
        {ticks.map((value) => (
          <span
            key={value}
            style={{
              left: 100 * (value - ticks[0]) /
                  (ticks[ticks.length - 1] - ticks[0]) + "%",
            }}
          >
            {value}
          </span>
        ))}
      </div>
    </div>
  );
}

// Provider's q2-p24h legend from https://mesonet.agron.iastate.edu/ogc/
export function PrecipLegend() {
  return (
    <div class="radar-legend precip-legend">
      <div class="radar-legend-title">24-hour precipitation · inches</div>
      <img
        width="256"
        height="30"
        src="/images/mrms_q3_p24h.png"
        alt="IEM precipitation scale, 0.25 to 15 inches"
      />
    </div>
  );
}
