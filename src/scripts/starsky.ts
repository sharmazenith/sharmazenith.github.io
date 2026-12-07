// Two live wallpapers, drawn on one canvas inside the persisted wallpaper layer (the layer ignores the pointer, so this listens on the window):
//  - "real"  (Your Sky):    the real bright stars, placed where they are overhead for this visitor right now, looking straight up. Hover for names.
//  - "atlas" (Sky Atlas):   the same real sky seen the way a planetarium shows it: you stand on the ground, facing a direction, the horizon with
//                           silhouetted trees along the bottom, twilight glow where the sun went down, constellation lines and names.
//                           Drag to turn around and tilt; click a star to open it in Stellarium Web.
// Location comes from the browser (asked once, kept only on this device) and falls back to a guess from the time zone. Nothing is sent anywhere.

type Mode = "real" | "atlas"
interface Star { nx: number; ny: number; size: number; base: number; speed: number; phase: number }
interface Named { body?: "sun" | "moon" | "planet"; note?: string; name: string; con: string; ra: number; dec: number; mag: number; tint: string; nx: number; ny: number; alt: number; az: number; v: [number, number, number]; up: boolean; size: number; phase: number; speed: number }
interface Deco { ra: number; dec: number; base: number; size: number; speed: number; phase: number; v: [number, number, number]; alt: number }

const COUNT = 220, SEED = 42
const PARALLAX_R = 0.22, PARALLAX = 3.5
const RAD = Math.PI / 180

const CONS: Record<string, string> = { Sun: "Our star", Moon: "The Moon", Planet: "Planet", And: "Andromeda", Aql: "Aquila", Aqr: "Aquarius", Ari: "Aries", Aur: "Auriga", Boo: "Boötes", CMa: "Canis Major", CMi: "Canis Minor", Cap: "Capricornus", Car: "Carina", Cas: "Cassiopeia", Cen: "Centaurus", Cep: "Cepheus", Cet: "Cetus", CrB: "Corona Borealis", Crv: "Corvus", Cru: "Crux", Cyg: "Cygnus", Dra: "Draco", Eri: "Eridanus", Gem: "Gemini", Gru: "Grus", Her: "Hercules", Hya: "Hydra", Leo: "Leo", Lep: "Lepus", Lib: "Libra", Lyr: "Lyra", Oph: "Ophiuchus", Ori: "Orion", Pav: "Pavo", Peg: "Pegasus", Per: "Perseus", Phe: "Phoenix", PsA: "Piscis Austrinus", Pup: "Puppis", Sco: "Scorpius", Ser: "Serpens", Sgr: "Sagittarius", Tau: "Taurus", TrA: "Triangulum Australe", UMa: "Ursa Major", UMi: "Ursa Minor", Vel: "Vela", Vir: "Virgo" }
// name | constellation | right ascension (hours) | declination (degrees) | apparent magnitude
const CAT = `Sirius|CMa|6.7525|-16.716|-1.46;Canopus|Car|6.3992|-52.696|-0.74;Arcturus|Boo|14.261|19.182|-0.05;Rigil Kentaurus|Cen|14.660|-60.835|-0.01;Vega|Lyr|18.6156|38.784|0.03;Capella|Aur|5.2782|45.998|0.08;Rigel|Ori|5.2423|-8.202|0.13;Procyon|CMi|7.6550|5.225|0.34;Achernar|Eri|1.6286|-57.237|0.46;Betelgeuse|Ori|5.9195|7.407|0.50;Hadar|Cen|14.0637|-60.373|0.61;Altair|Aql|19.8464|8.868|0.76;Acrux|Cru|12.4433|-63.099|0.76;Aldebaran|Tau|4.5987|16.509|0.85;Antares|Sco|16.4901|-26.432|0.96;Spica|Vir|13.4199|-11.161|0.97;Pollux|Gem|7.7553|28.026|1.14;Fomalhaut|PsA|22.9608|-29.622|1.16;Deneb|Cyg|20.6905|45.280|1.25;Mimosa|Cru|12.7954|-59.689|1.25;Regulus|Leo|10.1395|11.967|1.35;Adhara|CMa|6.9771|-28.972|1.50;Castor|Gem|7.5767|31.888|1.58;Gacrux|Cru|12.5194|-57.113|1.64;Shaula|Sco|17.5601|-37.104|1.62;Bellatrix|Ori|5.4189|6.350|1.64;Elnath|Tau|5.4382|28.608|1.65;Miaplacidus|Car|9.2200|-69.717|1.68;Alnilam|Ori|5.6036|-1.202|1.69;Alnair|Gru|22.1372|-46.961|1.74;Alnitak|Ori|5.6793|-1.943|1.77;Alioth|UMa|12.9005|55.960|1.77;Dubhe|UMa|11.0621|61.751|1.79;Mirfak|Per|3.4054|49.861|1.80;Wezen|CMa|7.1399|-26.393|1.83;Sargas|Sco|17.6220|-42.998|1.86;Kaus Australis|Sgr|18.4029|-34.385|1.85;Avior|Car|8.3752|-59.510|1.86;Alkaid|UMa|13.7923|49.313|1.86;Menkalinan|Aur|5.9921|44.948|1.90;Atria|TrA|16.8111|-69.028|1.91;Alhena|Gem|6.6285|16.399|1.93;Peacock|Pav|20.4275|-56.735|1.94;Mirzam|CMa|6.3783|-17.956|1.98;Alphard|Hya|9.4598|-8.659|1.98;Polaris|UMi|2.5303|89.264|1.98;Hamal|Ari|2.1195|23.463|2.00;Algieba|Leo|10.3329|19.842|2.01;Diphda|Cet|0.7265|-17.987|2.04;Nunki|Sgr|18.9211|-26.297|2.05;Menkent|Cen|14.1114|-36.370|2.06;Mirach|And|1.1622|35.621|2.05;Alpheratz|And|0.1398|29.091|2.06;Rasalhague|Oph|17.5822|12.560|2.07;Kochab|UMi|14.8451|74.156|2.08;Saiph|Ori|5.7959|-9.670|2.06;Denebola|Leo|11.8177|14.572|2.14;Algol|Per|3.1361|40.956|2.12;Mizar|UMa|13.3988|54.925|2.04;Merak|UMa|11.0307|56.382|2.37;Phecda|UMa|11.8972|53.695|2.44;Schedar|Cas|0.6751|56.537|2.24;Caph|Cas|0.1530|59.150|2.28;Eltanin|Dra|17.9434|51.489|2.23;Enif|Peg|21.7364|9.875|2.39;Markab|Peg|23.0793|15.205|2.49;Scheat|Peg|23.0629|28.083|2.42;Sadr|Cyg|20.3705|40.257|2.23;Albireo|Cyg|19.5120|27.960|3.18;Alphecca|CrB|15.5781|26.715|2.23;Sabik|Oph|17.1729|-15.725|2.43;Mintaka|Ori|5.5334|-0.299|2.23;Dschubba|Sco|16.0056|-22.622|2.32;Zubeneschamali|Lib|15.2835|-9.383|2.61;Zubenelgenubi|Lib|14.8478|-16.042|2.75;Gienah|Crv|12.2634|-17.542|2.59;Vindemiatrix|Vir|13.0364|10.959|2.83;Unukalhai|Ser|15.7378|6.426|2.65;Arneb|Lep|5.5455|-17.822|2.58;Naos|Pup|8.0597|-40.003|2.25;Suhail|Vel|9.1330|-43.433|2.21;Regor|Vel|8.1589|-47.337|1.78;Aspidiske|Car|9.2848|-59.275|2.25;Menkar|Cet|3.0380|4.090|2.53;Ankaa|Phe|0.4381|-42.306|2.39;Almach|And|2.0650|42.330|2.26;Alcyone|Tau|3.7914|24.105|2.87;Tarazed|Aql|19.7710|10.613|2.72;Alderamin|Cep|21.3096|62.586|2.51;Thuban|Dra|14.0731|64.376|3.65;Sadalsuud|Aqr|21.5260|-5.571|2.91;Sadalmelik|Aqr|22.0964|-0.320|2.96;Deneb Algedi|Cap|21.7840|-16.127|2.87;Ascella|Sgr|19.0435|-29.880|2.60;Kaus Media|Sgr|18.3499|-29.828|2.70;Sheliak|Lyr|18.8347|33.363|3.52;Ruchbah|Cas|1.4302|60.235|2.68;Megrez|UMa|12.2571|57.033|3.31;Navi|Cas|0.9451|60.717|2.47;Segin|Cas|1.9066|63.670|3.38;Aljanah|Cyg|20.7702|33.970|2.48;Fawaris|Cyg|19.7496|45.131|2.87;Sulafat|Lyr|18.9824|32.690|3.24;Zosma|Leo|11.2351|20.524|2.56;Chertan|Leo|11.2373|15.430|3.33;Alshain|Aql|19.9219|6.407|3.71;Algenib|Peg|0.2206|15.184|2.83;Imai|Cru|12.2524|-58.749|2.79;Mebsuta|Gem|6.7322|25.131|3.06;Tejat|Gem|6.3827|22.514|2.87;Wasat|Gem|7.3353|21.982|3.53;Acrab|Sco|16.0906|-19.805|2.62;Izar|Boo|14.7498|27.074|2.37;Seginus|Boo|14.5346|38.308|3.04;Nekkar|Boo|15.0324|40.391|3.5;Muphrid|Boo|13.9112|18.398|2.68;Porrima|Vir|12.6944|-1.449|2.74;Algorab|Crv|12.4977|-16.516|2.95;Kraz|Crv|12.5733|-23.397|2.65;Minkar|Crv|12.1686|-22.620|3.0;Meissa|Ori|5.9086|9.934|3.39;Hassaleh|Aur|4.9498|33.166|2.69;Aludra|CMa|7.4016|-29.303|2.45`
// the few stars whose colour you can actually see
const TINT: Record<string, string> = { Betelgeuse: "255,170,120", Antares: "255,150,110", Aldebaran: "255,185,130", Arcturus: "255,205,150", Rigel: "175,200,255", Spica: "170,195,255", Vega: "200,220,255", Bellatrix: "185,205,255", Regulus: "190,210,255", Sirius: "205,225,255", Achernar: "180,205,255", Hadar: "175,200,255" }
const named: Named[] = CAT.split(";").map((row, i) => {
  const [name, con, ra, dec, mag] = row.split("|")
  const m = Number(mag)
  return { name, con, ra: Number(ra) * 15 * RAD, dec: Number(dec) * RAD, mag: m, tint: TINT[name] ?? "255,255,255", nx: 0, ny: 0, alt: 0, az: 0, v: [0, 0, 0], up: false, size: Math.max(1.5, 3.7 - m * 0.7), phase: i * 1.7, speed: 0.25 + (i % 7) * 0.06 }
})
const byName = new Map(named.map((s) => [s.name, s]))
// the sun, the moon and the five bright planets are objects too: they move, so their positions are worked out each time (see project)
const mkBody = (name: string, con: string, body: Named["body"], mag: number, tint: string, size: number): Named => ({ name, con, body, ra: 0, dec: 0, mag, tint, nx: 0, ny: 0, alt: 0, az: 0, v: [0, 0, 0], up: false, size, phase: name.length * 1.3, speed: 0.2 })
const sunBody = mkBody("Sun", "Sun", "sun", -26.7, "255,240,205", 0)
const moonBody = mkBody("Moon", "Moon", "moon", -12.5, "245,243,232", 0)
const planetBodies = [mkBody("Mercury", "Planet", "planet", 0.2, "205,200,195", 3), mkBody("Venus", "Planet", "planet", -4.0, "255,250,235", 5), mkBody("Mars", "Planet", "planet", 0.9, "255,150,110", 3.2), mkBody("Jupiter", "Planet", "planet", -2.1, "255,238,205", 4.2), mkBody("Saturn", "Planet", "planet", 0.7, "240,222,170", 3.2)]
named.push(sunBody, moonBody, ...planetBodies)
// orbital elements for the planets (JPL, "approximate positions", good for a few arcminutes through 2050):
// a, da, e, de, inclination, dI, mean longitude, dL, longitude of perihelion, dW, ascending node, dO, per century
const ELEMENTS: Record<string, number[]> = {
  Mercury: [0.38709927, 0.00000037, 0.20563593, 0.00001906, 7.00497902, -0.00594749, 252.2503235, 149472.67411175, 77.45779628, 0.16047689, 48.33076593, -0.12534081],
  Venus: [0.72333566, 0.0000039, 0.00677672, -0.00004107, 3.39467605, -0.0007889, 181.9790995, 58517.81538729, 131.60246718, 0.00268329, 76.67984255, -0.27769418],
  Earth: [1.00000261, 0.00000562, 0.01671123, -0.00004392, -0.00001531, -0.01294668, 100.46457166, 35999.37244981, 102.93768193, 0.32327364, 0, 0],
  Mars: [1.52371034, 0.00001847, 0.0933941, 0.00007882, 1.84969142, -0.00813131, -4.55343205, 19140.30268499, -23.94362959, 0.44441088, 49.55953891, -0.29257343],
  Jupiter: [5.202887, -0.00011607, 0.04838624, -0.00013253, 1.30439695, -0.00183714, 34.39644051, 3034.74612775, 14.72847983, 0.21252668, 100.47390909, 0.20469106],
  Saturn: [9.53667594, -0.0012506, 0.05386179, -0.00050991, 2.48599187, 0.00193609, 49.95424423, 1222.49362201, 92.59887831, -0.41897216, 113.66242448, -0.28867794],
}
function helio(name: string, T: number): [number, number, number] {
  const e = ELEMENTS[name], a = e[0] + e[1] * T, ecc = e[2] + e[3] * T, I = (e[4] + e[5] * T) * RAD, L = e[6] + e[7] * T, wb = e[8] + e[9] * T, om = (e[10] + e[11] * T) * RAD
  let M = (((L - wb) % 360) + 540) % 360 - 180; M *= RAD
  let E = M + ecc * Math.sin(M)
  for (let i = 0; i < 6; i++) E = M + ecc * Math.sin(E)
  const xv = a * (Math.cos(E) - ecc), yv = a * Math.sqrt(1 - ecc * ecc) * Math.sin(E)
  const v = Math.atan2(yv, xv), r = Math.hypot(xv, yv), w2 = (wb * RAD - om) + v
  return [r * (Math.cos(om) * Math.cos(w2) - Math.sin(om) * Math.sin(w2) * Math.cos(I)), r * (Math.sin(om) * Math.cos(w2) + Math.cos(om) * Math.sin(w2) * Math.cos(I)), r * Math.sin(w2) * Math.sin(I)]
}
function eclToEq(lon: number, lat: number, eps: number) {
  const x = Math.cos(lat) * Math.cos(lon), y = Math.cos(lat) * Math.sin(lon), z = Math.sin(lat)
  return { ra: Math.atan2(y * Math.cos(eps) - z * Math.sin(eps), x), dec: Math.asin(y * Math.sin(eps) + z * Math.cos(eps)) }
}
let moonK = 0.5, moonName = "" // how much of the moon is lit, and what to call it tonight
// sky colours by how high the sun is: [sun altitude, top, middle, near the horizon, warm glow, how visible the stars are]
const SKY: [number, number[], number[], number[], number, number][] = [
  [30, [78, 140, 214], [128, 180, 232], [190, 218, 242], 0, 0],
  [8, [72, 126, 200], [136, 172, 216], [226, 206, 190], 0.22, 0],
  [0, [44, 74, 138], [128, 126, 166], [246, 168, 108], 0.8, 0.02],
  [-4, [28, 48, 104], [92, 86, 138], [232, 130, 98], 0.62, 0.25],
  [-8, [20, 32, 80], [52, 56, 110], [158, 94, 104], 0.4, 0.6],
  [-12, [17, 22, 50], [38, 46, 82], [84, 80, 108], 0.2, 0.9],
  [-18, [15, 18, 34], [29, 33, 56], [66, 68, 92], 0.08, 1],
]
function skyAt(alt: number) {
  if (alt >= SKY[0][0]) return { top: SKY[0][1], mid: SKY[0][2], low: SKY[0][3], glow: SKY[0][4], sv: SKY[0][5] }
  const last = SKY[SKY.length - 1]
  if (alt <= last[0]) return { top: last[1], mid: last[2], low: last[3], glow: last[4], sv: last[5] }
  for (let i = 0; i < SKY.length - 1; i++) {
    const a = SKY[i], b = SKY[i + 1]
    if (alt <= a[0] && alt >= b[0]) {
      const t = (a[0] - alt) / (a[0] - b[0])
      return { top: mix(a[1], b[1], t), mid: mix(a[2], b[2], t), low: mix(a[3], b[3], t), glow: a[4] + (b[4] - a[4]) * t, sv: a[5] + (b[5] - a[5]) * t }
    }
  }
  return { top: last[1], mid: last[2], low: last[3], glow: last[4], sv: last[5] }
}
// constellation figures: lines between stars above
const FIGURES: { con: string; links: [string, string][] }[] = [
  { con: "UMa", links: [["Dubhe", "Merak"], ["Merak", "Phecda"], ["Phecda", "Megrez"], ["Megrez", "Dubhe"], ["Megrez", "Alioth"], ["Alioth", "Mizar"], ["Mizar", "Alkaid"]] },
  { con: "UMi", links: [["Polaris", "Kochab"]] },
  { con: "Cas", links: [["Caph", "Schedar"], ["Schedar", "Navi"], ["Navi", "Ruchbah"], ["Ruchbah", "Segin"]] },
  { con: "Ori", links: [["Meissa", "Betelgeuse"], ["Meissa", "Bellatrix"], ["Bellatrix", "Mintaka"], ["Betelgeuse", "Alnitak"], ["Mintaka", "Alnilam"], ["Alnilam", "Alnitak"], ["Mintaka", "Rigel"], ["Alnitak", "Saiph"], ["Rigel", "Saiph"]] },
  { con: "Leo", links: [["Regulus", "Algieba"], ["Algieba", "Zosma"], ["Zosma", "Denebola"], ["Denebola", "Chertan"], ["Chertan", "Regulus"]] },
  { con: "Gem", links: [["Castor", "Pollux"], ["Castor", "Mebsuta"], ["Mebsuta", "Tejat"], ["Pollux", "Wasat"], ["Wasat", "Alhena"]] },
  { con: "Tau", links: [["Aldebaran", "Elnath"]] },
  { con: "Aur", links: [["Capella", "Menkalinan"], ["Menkalinan", "Elnath"], ["Elnath", "Hassaleh"], ["Hassaleh", "Capella"]] },
  { con: "Boo", links: [["Arcturus", "Izar"], ["Izar", "Seginus"], ["Seginus", "Nekkar"], ["Arcturus", "Muphrid"]] },
  { con: "Vir", links: [["Spica", "Porrima"], ["Porrima", "Vindemiatrix"]] },
  { con: "Crv", links: [["Gienah", "Algorab"], ["Algorab", "Kraz"], ["Kraz", "Minkar"], ["Minkar", "Gienah"]] },
  { con: "Cyg", links: [["Deneb", "Sadr"], ["Sadr", "Albireo"], ["Fawaris", "Sadr"], ["Sadr", "Aljanah"]] },
  { con: "Lyr", links: [["Vega", "Sheliak"], ["Sheliak", "Sulafat"], ["Sulafat", "Vega"]] },
  { con: "Aql", links: [["Tarazed", "Altair"], ["Altair", "Alshain"]] },
  { con: "Peg", links: [["Markab", "Scheat"], ["Scheat", "Alpheratz"], ["Alpheratz", "Algenib"], ["Algenib", "Markab"], ["Markab", "Enif"]] },
  { con: "And", links: [["Alpheratz", "Mirach"], ["Mirach", "Almach"]] },
  { con: "CMa", links: [["Sirius", "Mirzam"], ["Sirius", "Wezen"], ["Wezen", "Adhara"], ["Wezen", "Aludra"]] },
  { con: "Sco", links: [["Dschubba", "Acrab"], ["Dschubba", "Antares"]] },
  { con: "Sgr", links: [["Kaus Australis", "Kaus Media"], ["Kaus Media", "Kaus Borealis"], ["Kaus Media", "Ascella"], ["Ascella", "Nunki"]] },
  { con: "Cru", links: [["Acrux", "Gacrux"], ["Mimosa", "Imai"]] },
  { con: "Cen", links: [["Hadar", "Rigil Kentaurus"]] },
  { con: "Per", links: [["Mirfak", "Algol"]] },
]

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const mix = (a: number[], b: number[], t: number) => a.map((x, i) => Math.round(x + (b[i] - x) * t))
function rng(seed: number) {
  let t = seed >>> 0
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296 }
}

const rand = rng(SEED)
const stars: Star[] = Array.from({ length: COUNT }, () => ({ nx: 0.04 + rand() * 0.92, ny: 0.04 + rand() * 0.92, size: 0.7 + rand() * 1.4, base: 0.15 + rand() * 0.45, speed: 0.35 + rand() * 1.1, phase: rand() * Math.PI * 2 }))
// faint stars spread over the whole celestial sphere, so they turn and set with the real ones in the atlas (decoration, not a catalogue)
const decos: Deco[] = Array.from({ length: 4500 }, () => {
  const z = rand() * 2 - 1, ra = rand() * Math.PI * 2, dec = Math.asin(z)
  return { ra, dec, base: 0.3 + rand() * rand() * 0.7, size: 0.7 + rand() * rand() * rand() * 3, speed: 0.3 + rand() * 1, phase: rand() * 6.28, v: [0, 0, 0], alt: 0 }
})
// the landscape: three layers seen from where you stand, each a height (degrees above the horizon) for every compass bearing. Fixed by a seed,
// so it is the same every visit: distant hills, a belt of trees (round oaks and pointed pines, with gaps), and the grass at your feet.
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
const wrap = (a: number) => ((a % 360) + 360) % 360
const belt = (() => {
  const r = rng(11), list: { c: number; w: number; h: number; pine: boolean }[] = []
  for (let a = 0; a < 360; a += 2.4 + r() * 4.4) {
    if (r() < 0.14) continue // a gap, so the hills show through
    const pine = r() < 0.4
    list.push({ c: a, pine, w: pine ? 1.4 + r() * 1.1 : 2.4 + r() * 2.6, h: pine ? 4 + r() * 5 : 3 + r() * r() * 5.5 })
  }
  return list
})()
const farHills = (az: number) => 2.2 + 1.6 * Math.sin(az * RAD * 2 + 0.7) + 0.9 * Math.sin(az * RAD * 5 + 2) + 0.5 * Math.sin(az * RAD * 11)
function treeline(az: number) {
  let hgt = 0.9
  for (const t of belt) {
    let d = Math.abs(az - t.c); if (d > 180) d = 360 - d
    if (d >= t.w) continue
    const q = d / t.w
    let v: number
    if (t.pine) { const tier = (1 - q) * 6, edge = tier - Math.floor(tier); v = t.h * (1 - q) * (0.9 + 0.1 * edge) } // a point, with branch tiers
    else v = t.h * Math.sqrt(1 - q * q) * (0.9 + 0.1 * Math.sin(az * 31 + t.c)) // a rounded crown with a ragged edge
    hgt = Math.max(hgt, v)
  }
  return hgt
}
const grass = (az: number) => 0.18 + 0.14 * Math.sin(az * RAD * 3) + 0.2 * hash(Math.floor(az * 9)) // short blades along the near edge

import moonUrl from "../assets/moon.png?url" // NASA/LRO full-moon image (public domain), cropped to the disc
const moonImg = new Image(); let moonReady = false
moonImg.onload = () => { moonReady = true }; moonImg.src = moonUrl
const layer = document.getElementById("wallpaper") as HTMLElement | null
const label = document.getElementById("sky-label") as HTMLElement | null
const labelName = label?.querySelector("b") ?? null
const labelSub = label?.querySelector("i") ?? null
const calm = matchMedia("(prefers-reduced-motion: reduce)")

let mode: Mode = "real"
let canvas: HTMLCanvasElement | null = null
let ctx: CanvasRenderingContext2D | null = null
let raf = 0
let w = 1, h = 1, dpr = 1
const ptr = { x: -1, y: -1, inside: false }
let hovered: Named | null = null
let lastProject = 0
let sun = { alt: -30, az: 0 }
// atlas view: which way you face and how high you look (radians)
let viewAz = Math.PI, viewAlt = 25 * RAD
let velAz = 0, velAlt = 0
let drag: { x: number; y: number; moved: number } | null = null
const empty = (el: EventTarget | null) => el instanceof Element && !el.closest("a, button, input, textarea, select, p, h1, h2, h3, li, span, figure, b, i, label, .sky-label")

// ---- where and when the visitor is ----
let loc = { lat: 38, lon: -new Date().getTimezoneOffset() / 4 } // until the browser says otherwise: a guess from the time zone
try { const v = JSON.parse(localStorage.getItem("sky-loc") ?? "null"); if (v && Number.isFinite(v.lat) && Number.isFinite(v.lon)) loc = v } catch { /* use the guess */ }
let asked = false
function askLocation() {
  if (asked || !navigator.geolocation) return
  asked = true
  navigator.geolocation.getCurrentPosition((p) => {
    loc = { lat: Math.round(p.coords.latitude * 10) / 10, lon: Math.round(p.coords.longitude * 10) / 10 } // one decimal: about 10 km, plenty for stars
    try { localStorage.setItem("sky-loc", JSON.stringify(loc)) } catch { /* lasts this visit */ }
    project(); faceDefault()
  }, () => { /* declined or unavailable: keep the guess */ }, { timeout: 10_000, maximumAge: 86_400_000 })
}
// open facing something worth seeing: the sun while it is rising or setting, the moon if it is up at night, otherwise toward the equator side
const faceDefault = () => {
  if (sunBody.alt > -14 && sunBody.alt < 30) viewAz = sunBody.az
  else if (moonBody.alt > 8 && sunBody.alt < -14) viewAz = moonBody.az
  else viewAz = loc.lat >= 0 ? Math.PI : 0
}
// look high enough that the horizon sits near the bottom of the screen and the land is a thin band, not a third of the view
function defaultAlt() { const Y = (0.93 * h - h / 2) / (Math.max(w, h * 1.35) / 2.08); return clamp(2 * Math.atan(Y / 2), 12 * RAD, 50 * RAD) }

function horizonOf(raR: number, decR: number, lst: number, phi: number) {
  const H = lst - raR
  const sinAlt = Math.sin(decR) * Math.sin(phi) + Math.cos(decR) * Math.cos(phi) * Math.cos(H)
  const alt = Math.asin(clamp(sinAlt, -1, 1))
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(decR) * Math.cos(phi)) + Math.PI // from north, through east
  return { alt, az }
}
// every few seconds: where each star is, as altitude/azimuth, and as a direction vector (east, north, up); and where the sun is
function project() {
  lastProject = performance.now()
  const jd = Date.now() / 86400000 + 2440587.5
  const n = jd - 2451545
  const gmst = (((280.46061837 + 360.98564736629 * n) % 360) + 360) % 360
  const lst = (gmst + loc.lon) * RAD, phi = loc.lat * RAD
  const R0 = 0.21 * Math.max(w, h), cx = w / 2, cy = h / 2
  // where the sun, moon and planets are right now
  const T = n / 36525, eps = (23.43929111 - 0.0130042 * T) * RAD
  const Ls = 280.46 + 0.9856474 * n, gs = (357.528 + 0.9856003 * n) * RAD
  const lamS = (Ls + 1.915 * Math.sin(gs) + 0.02 * Math.sin(2 * gs)) * RAD
  const sq = eclToEq(lamS, 0, eps); sunBody.ra = sq.ra; sunBody.dec = sq.dec
  const sr = (x: number) => Math.sin(x * RAD)
  const Lm = 218.3164477 + 481267.88123421 * T, D = 297.8501921 + 445267.1114034 * T, Ms = 357.5291092 + 35999.0502909 * T, Mm = 134.9633964 + 477198.8675055 * T, F = 93.272095 + 483202.0175233 * T
  const lonM = Lm + 6.289 * sr(Mm) + 1.274 * sr(2 * D - Mm) + 0.658 * sr(2 * D) + 0.214 * sr(2 * Mm) - 0.186 * sr(Ms) - 0.114 * sr(2 * F) + 0.059 * sr(2 * D - 2 * Mm) + 0.057 * sr(2 * D - Ms - Mm) + 0.053 * sr(2 * D + Mm) + 0.046 * sr(2 * D - Ms) + 0.041 * sr(Mm - Ms) - 0.035 * sr(D) - 0.03 * sr(Mm + Ms)
  const latM = 5.128 * sr(F) + 0.281 * sr(Mm + F) + 0.278 * sr(Mm - F) + 0.173 * sr(2 * D - F) + 0.055 * sr(2 * D + F - Mm) + 0.046 * sr(2 * D - F - Mm)
  const mq = eclToEq(lonM * RAD, latM * RAD, eps); moonBody.ra = mq.ra; moonBody.dec = mq.dec
  const cosPsi = Math.sin(sq.dec) * Math.sin(mq.dec) + Math.cos(sq.dec) * Math.cos(mq.dec) * Math.cos(sq.ra - mq.ra)
  moonK = (1 - cosPsi) / 2
  const elong = (((lonM - lamS / RAD) % 360) + 360) % 360
  const names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"]
  moonName = names[Math.floor(((elong + 22.5) % 360) / 45)]
  moonBody.note = `${moonName} · ${Math.round(moonK * 100)}% lit`
  const earth = helio("Earth", T)
  for (const pb of planetBodies) {
    const hp = helio(pb.name, T), gx = hp[0] - earth[0], gy = hp[1] - earth[1], gz = hp[2] - earth[2]
    const pq = eclToEq(Math.atan2(gy, gx), Math.atan2(gz, Math.hypot(gx, gy)), eps)
    pb.ra = pq.ra; pb.dec = pq.dec
  }
  for (const s of named) {
    const { alt, az } = horizonOf(s.ra, s.dec, lst, phi)
    s.alt = alt / RAD; s.az = az; s.up = alt > 0.02
    s.v = [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)]
    if (!s.up) continue
    const r = 2 * R0 * Math.tan((Math.PI / 2 - alt) / 2) // the looking-up planisphere used by "Your Sky"
    s.nx = (cx - r * Math.sin(az)) / w
    s.ny = (cy - r * Math.cos(az)) / h
  }
  if (mode === "atlas") for (const d of decos) {
    const { alt, az } = horizonOf(d.ra, d.dec, lst, phi)
    d.alt = alt / RAD; d.v = [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)]
  }
  sun = { alt: sunBody.alt, az: sunBody.az }
  const day = mode === "atlas" && sun.alt > 3 // only the Sky Atlas has a daytime sky; Your Sky is always dark space, whatever the sun is doing
  if (layer) { if (day) layer.dataset.day = "1"; else layer.removeAttribute("data-day") } // by day the page's text turns dark (see the CSS)
  if (label) label.dataset.day = day ? "1" : "0"
}

function size() {
  if (!canvas || !layer) return
  const r = layer.getBoundingClientRect()
  w = Math.max(1, r.width); h = Math.max(1, r.height); dpr = Math.min(2, devicePixelRatio || 1)
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
  project()
}

function setLabel(s: Named | null, x = 0, y = 0) {
  hovered = s
  if (!label || !labelName || !labelSub) return
  if (!s) { label.classList.remove("on"); return }
  labelName.textContent = s.name
  labelSub.textContent = s.note ?? `${CONS[s.con] ?? s.con} · ${s.mag.toFixed(1)} mag`
  const r = layer?.getBoundingClientRect()
  const left = (r?.left ?? 0) + x, top = (r?.top ?? 0) + y
  const flip = x > w - 190
  label.dataset.flip = flip ? "1" : "0"
  label.dataset.link = mode === "atlas" ? "1" : "0"
  const low = y < 56 // too near the header to sit above the star: hang it below instead
  label.style.transform = `translate(${Math.round(left + (flip ? -16 : 16))}px, ${Math.round(top + (low ? 12 : -30))}px)`
  label.hidden = false
  label.classList.add("on")
}

// ---- the planetarium view ----
function camera() {
  const A = viewAz, a = viewAlt
  const f: [number, number, number] = [Math.cos(a) * Math.sin(A), Math.cos(a) * Math.cos(A), Math.sin(a)]
  const r: [number, number, number] = [Math.cos(A), -Math.sin(A), 0]
  const u: [number, number, number] = [-Math.sin(a) * Math.sin(A), -Math.sin(a) * Math.cos(A), Math.cos(a)]
  const S = Math.max(w, h * 1.35) / 2.08 // about 110 degrees across on a wide screen
  return { f, r, u, S }
}
function toScreen(v: number[], cam: ReturnType<typeof camera>) {
  const cz = v[0] * cam.f[0] + v[1] * cam.f[1] + v[2] * cam.f[2]
  if (cz < -0.9) return null
  const k = 2 / (1 + cz)
  const X = (v[0] * cam.r[0] + v[1] * cam.r[1] + v[2] * cam.r[2]) * k
  const Y = (v[0] * cam.u[0] + v[1] * cam.u[1] + v[2] * cam.u[2]) * k
  return { x: w / 2 + cam.S * X, y: h / 2 - cam.S * Y, cz }
}
const dirOf = (azRad: number, altDeg: number): [number, number, number] => { const al = altDeg * RAD; return [Math.cos(al) * Math.sin(azRad), Math.cos(al) * Math.cos(azRad), Math.sin(al)] }

function drawAtlas(t: number) {
  if (!ctx) return
  if (!drag && (Math.abs(velAz) > 0.00005 || Math.abs(velAlt) > 0.00005)) { viewAz += velAz; viewAlt = clamp(viewAlt + velAlt, 6 * RAD, 86 * RAD); velAz *= 0.93; velAlt *= 0.93 }
  const cam = camera()
  const hz = toScreen(dirOf(viewAz, 0), cam)
  const yh = hz ? hz.y : h * 0.95
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.globalAlpha = 1
  // the sky follows the real sun: day blue, a golden sunset, the blue hour, then night with its stars
  const sk = skyAt(sun.alt), top = sk.top, mid = sk.mid, low = sk.low, sv = sk.sv
  const phase = sun.alt > 8 ? "day" : "night" // the page reads this to pick a label colour that stays readable on the sky
  if (layer && layer.dataset.sky !== phase) layer.dataset.sky = phase
  const dl = clamp((sun.alt + 6) / 14, 0, 1) // how much daylight there is on the land
  const k = clamp(1 - sv, 0, 1)
  const g = ctx.createLinearGradient(0, 0, 0, Math.max(yh, 1))
  g.addColorStop(0, `rgb(${top})`); g.addColorStop(0.6, `rgb(${mid})`); g.addColorStop(1, `rgb(${low})`)
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h)
  // a low warm haze all round the horizon, strongest toward the sun
  const hz2 = ctx.createLinearGradient(0, yh - 170, 0, yh)
  hz2.addColorStop(0, "rgba(200,120,80,0)"); hz2.addColorStop(1, `rgba(214,128,84,${0.06 + 0.2 * sk.glow})`)
  ctx.fillStyle = hz2; ctx.fillRect(0, Math.max(0, yh - 170), w, 175)
  // the glow around where the sun is, or went down
  const sp = toScreen(dirOf(sun.az, Math.max(sun.alt, -2) * 0.3), cam)
  if (sp && sp.cz > -0.2 && sk.glow > 0.02) {
    const rad = 0.8 * Math.max(w, h * 1.3), gl = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, rad)
    const a = sk.glow * 0.85
    gl.addColorStop(0, `rgba(255,170,90,${a})`); gl.addColorStop(0.35, `rgba(240,125,75,${a * 0.42})`); gl.addColorStop(1, "rgba(200,90,70,0)")
    ctx.fillStyle = gl; ctx.fillRect(0, 0, w, h)
  }

  // constellation lines and names
  const px = ptr.inside ? ptr.x : -999, py = ptr.inside ? ptr.y : -999
  const hit = matchMedia("(pointer: coarse)").matches ? 30 : 15
  const pos = new Map<Named, { x: number; y: number }>()
  for (const s of named) { if (s.alt < -1) continue; const p = toScreen(s.v, cam); if (p && p.x > -40 && p.x < w + 40 && p.y > -40 && p.y < h + 40) pos.set(s, p) }
  ctx.lineWidth = 1; ctx.strokeStyle = "rgba(150,170,215,.32)"
  ctx.font = "500 11px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"
  if (sv > 0.04) for (const fig of FIGURES) {
    let sx = 0, sy = 0, c = 0, near = 1e9
    ctx.beginPath()
    for (const [a, b] of fig.links) {
      const A = byName.get(a), B = byName.get(b), pa = A && pos.get(A), pb = B && pos.get(B)
      if (!pa || !pb) continue
      ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); sx += pa.x + pb.x; sy += pa.y + pb.y; c += 2
      if (ptr.inside) near = Math.min(near, Math.hypot((pa.x + pb.x) / 2 - px, (pa.y + pb.y) / 2 - py), Math.hypot(pa.x - px, pa.y - py), Math.hypot(pb.x - px, pb.y - py))
    }
    const fa = sv * (ptr.inside ? clamp(1 - near / 260, 0, 1) : 0)
    ctx.globalAlpha = fa
    if (fa > 0.01) ctx.stroke()
    if (c >= 4) {
      const x = sx / c, y = sy / c
      if (fa > 0.01 && x > 30 && x < w - 30 && y > 24 && y < yh - 20) { ctx.fillStyle = "rgba(125,150,215,.42)"; ctx.fillText((CONS[fig.con] ?? fig.con).toUpperCase().split("").join(" "), x, y + 18) }
    }
  }

  // faint stars, then the named ones
  ctx.globalAlpha = 1
  for (const d of decos) {
    if (sv < 0.02) break
    if (d.alt < 0.5) continue
    const p = toScreen(d.v, cam); if (!p || p.x < -4 || p.x > w + 4 || p.y < -4 || p.y > h + 4) continue
    const ext = clamp(d.alt / 20, 0.15, 1), tw = calm.matches ? 0.85 : 0.65 + 0.35 * Math.sin(t * d.speed * 6.28 + d.phase)
    ctx.globalAlpha = clamp(d.base * tw * ext * sv, 0, 0.95); ctx.fillStyle = "#fff"
    ctx.beginPath(); ctx.arc(p.x, p.y, d.size / 2, 0, 6.2832); ctx.fill()
  }
  let best: Named | null = null, bestD = hit, bx = 0, by = 0
  for (const [s, p] of pos) {
    if (s.alt < 0) continue
    if (ptr.inside) { const dd = Math.hypot(p.x - px, p.y - py); if (dd < bestD) { best = s; bestD = dd; bx = p.x; by = p.y } }
    if (s.body === "sun" || s.body === "moon") continue
    const vis = s.body === "planet" ? Math.max(sv, s.mag < -3 ? 0.95 : s.mag < -1.5 ? 0.55 : 0) : sv
    if (vis < 0.03) continue
    const ext = clamp(s.alt / 9, 0.2, 1) * vis, tw = calm.matches ? 0.9 : 0.86 + 0.14 * Math.sin(t * s.speed * 6.28 + s.phase)
    const r = s.size / 2
    const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2)
    gr.addColorStop(0, `rgba(${s.tint},${0.16 * ext})`); gr.addColorStop(1, `rgba(${s.tint},0)`)
    ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.2, 0, 6.2832); ctx.fill()
    ctx.globalAlpha = clamp(tw * ext, 0.1, 1); ctx.fillStyle = `rgb(${s.tint})`; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.2832); ctx.fill()
  }
  if (best !== hovered) setLabel(best, bx, by); else if (best) setLabel(best, bx, by)
  ctx.globalAlpha = 1; ctx.font = "400 12px system-ui, sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "middle"
  for (const [s, p] of pos) { // the brightest keep their names on, as in a planetarium
    if (s.body !== "planet" || (sv < 0.3 && s.mag > -1.5) || s.mag > 1.8 || s.alt < 4 || s === hovered || p.y > yh - 24 || p.x < 10 || p.x > w - 90 || p.y < 14) continue
    ctx.fillStyle = "rgba(215,225,245,.7)"; ctx.fillText(s.name, p.x + 9, p.y - 1)
  }
  if (hovered && ptr.inside) {
    const hp = pos.get(hovered)
    if (hp) {
      const r = hovered.size / 2 + 7
      ctx.globalAlpha = 0.6; ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = 0.75
      ctx.beginPath(); ctx.arc(hp.x, hp.y, r, 0, 6.2832); ctx.stroke()
      const flip = hp.x > w - 190, low = hp.y < 56, dx = (flip ? -1 : 1), dy = (low ? 1 : -1)
      ctx.beginPath(); ctx.moveTo(hp.x + dx * r * 0.7, hp.y + dy * r * 0.7); ctx.lineTo(hp.x + dx * (r * 0.7 + 9), hp.y + dy * (r * 0.7 + 9)); ctx.stroke()
    }
  }

  // the sun and the moon
  for (const b of [sunBody, moonBody]) {
    const p = pos.get(b); if (!p || b.alt < -2.5) continue
    ctx.globalAlpha = 1
    if (b === sunBody) {
      const warm = clamp((sun.alt + 2) / 14, 0, 1) // low on the horizon the sun is orange, higher it turns white
      const col = mix([255, 150, 70], [255, 246, 220], warm)
      const R1 = 150 + 90 * (1 - warm), gl = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R1)
      gl.addColorStop(0, `rgba(${col},.95)`); gl.addColorStop(0.1, `rgba(${col},.45)`); gl.addColorStop(1, `rgba(${col},0)`)
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(p.x, p.y, R1, 0, 6.2832); ctx.fill()
      ctx.fillStyle = `rgb(${mix(col, [255, 255, 248], 0.5)})`; ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, 6.2832); ctx.fill()
    } else {
      const r = 22, nightVis = clamp(1 - dl * 0.5, 0.5, 1)
      const gl = ctx.createRadialGradient(p.x, p.y, r, p.x, p.y, r * 3.6)
      gl.addColorStop(0, `rgba(205,215,245,${0.14 * (0.3 + moonK) * nightVis})`); gl.addColorStop(1, "rgba(205,215,245,0)")
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.6, 0, 6.2832); ctx.fill()
      const sp2 = toScreen(sunBody.v, cam), ang = sp2 ? Math.atan2(sp2.y - p.y, sp2.x - p.x) : 0
      ctx.save(); ctx.translate(p.x, p.y)
      if (moonReady) ctx.drawImage(moonImg, -r, -r, 2 * r, 2 * r)
      else { ctx.fillStyle = "#d8d5ca"; ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.2832); ctx.fill() }
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.2832); ctx.clip()
      ctx.rotate(ang)
      const a2 = (1 - 2 * moonK) * r, ax = Math.max(0.01, Math.abs(a2))
      ctx.beginPath(); ctx.arc(0, 0, r + 0.5, Math.PI / 2, (3 * Math.PI) / 2, false)
      ctx.ellipse(0, 0, ax, r + 0.5, 0, (3 * Math.PI) / 2, Math.PI / 2, a2 < 0)
      ctx.closePath(); ctx.fillStyle = `rgba(${mix([20, 24, 40], [120, 160, 205], dl)},${0.9 - 0.25 * dl})`; ctx.fill()
      ctx.restore()
      if (!ptr.inside || hovered !== moonBody) { ctx.font = "500 11px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = `rgba(225,230,245,${0.7 * (1 - dl)})`; ctx.fillText("Moon", p.x, p.y + r + 14) }
    }
  }

  // the landscape, far to near: hills, then trees, then the grass under your feet
  ctx.globalAlpha = 1
  const c0 = viewAz / RAD
  const layerPath = (height: (az: number) => number, step: number) => {
    ctx!.beginPath()
    let first: { x: number; y: number } | null = null, last: { x: number; y: number } | null = null
    for (let d = -110; d <= 110; d += step) {
      const az = c0 + d, p = toScreen(dirOf(az * RAD, height(wrap(az))), cam)
      if (!p) continue
      if (!first) { first = p; ctx!.moveTo(p.x, p.y) } else ctx!.lineTo(p.x, p.y)
      last = p
    }
    if (first && last) { ctx!.lineTo(last.x + 400, h + 60); ctx!.lineTo(first.x - 400, h + 60); ctx!.closePath() }
    return !!(first && last)
  }
  const tone = (f: number, add = 0) => `rgb(${low.map((c, i) => Math.round(c * f + add * [1, 1.1, 1.4][i]))})`
  const lit = (night: number[], day: number[]) => `rgb(${mix(night, day, dl)})`
  // distant hills with a ragged far treeline
  const ragged = (az: number) => farHills(az) + 0.35 * hash(Math.floor(az * 6)) + 0.25 * Math.sin(az * 2.3)
  if (layerPath(ragged, 0.6)) { ctx.fillStyle = dl > 0.5 ? lit([20, 24, 40], [104, 134, 150]) : `rgb(${mix(low, [14, 16, 24], 0.7)})`; ctx.fill() }
  // the trees: round-crowned oaks built from overlapping leaf masses, and ragged pines, nearly black against the sky
  const treeCol = lit([9, 10, 14], [40, 70, 48])
  const trunkCol = lit([7, 8, 11], [46, 40, 34])
    const near = (az: number) => { let d = Math.abs(wrap(az) - wrap(c0)); if (d > 180) d = 360 - d; return d < 125 }
  belt.forEach((tr, i) => {
    if (!near(tr.c)) return
    const b0 = toScreen(dirOf(tr.c * RAD, 0), cam), b1 = toScreen(dirOf(tr.c * RAD, 1 * RAD / RAD), cam)
    if (!b0 || !b1) return
    const ps = Math.hypot(b1.x - b0.x, b1.y - b0.y) // pixels per degree here
    const H = tr.h * ps, W = tr.w * ps, bx = b0.x, by = b0.y + 1.5
    if (bx < -W * 2 || bx > w + W * 2) return
    const rr = (n: number) => hash(i * 17.3 + n * 5.1)
    ctx!.fillStyle = trunkCol
    if (tr.pine) {
      ctx!.fillStyle = treeCol; ctx!.beginPath(); ctx!.moveTo(bx - W * 0.1, by)
      const tiers = 9
      for (let k = 0; k < tiers; k++) { const f = k / tiers, y = by - H * (0.06 + 0.94 * f), wd = W * (0.95 * (1 - f) + 0.05) * (0.8 + 0.4 * rr(k)); ctx!.lineTo(bx - wd, y + H * 0.05); ctx!.lineTo(bx - wd * 0.45, y) }
      ctx!.lineTo(bx + (rr(40) - 0.5) * W * 0.1, by - H)
      for (let k = tiers - 1; k >= 0; k--) { const f = k / tiers, y = by - H * (0.06 + 0.94 * f), wd = W * (0.95 * (1 - f) + 0.05) * (0.8 + 0.4 * rr(k + 20)); ctx!.lineTo(bx + wd * 0.45, y); ctx!.lineTo(bx + wd, y + H * 0.05) }
      ctx!.lineTo(bx + W * 0.1, by); ctx!.closePath(); ctx!.fill()
    } else {
      const th = H * (0.34 + 0.1 * rr(1))
      ctx!.fillRect(bx - W * 0.07, by - th, W * 0.14, th + 2)
      ctx!.beginPath(); ctx!.moveTo(bx, by - th * 0.5); ctx!.lineTo(bx - W * 0.45, by - th * 1.15); ctx!.lineTo(bx - W * 0.35, by - th * 1.2); ctx!.lineTo(bx, by - th * 0.8); ctx!.fill()
      ctx!.fillStyle = treeCol
      const n = 70
      for (let k = 0; k < n; k++) {
        const ang = rr(k) * 6.2832, rad = Math.sqrt(rr(k + 50)) * 0.5
        const cx = bx + Math.cos(ang) * rad * W * 1.5, cy = by - th - (H - th) * 0.5 + Math.sin(ang) * rad * (H - th) * 0.95
        const cr = (H - th) * (0.1 + 0.1 * rr(k + 90))
        ctx!.beginPath(); ctx!.arc(cx, cy, cr, 0, 6.2832); ctx!.fill()
      }
    }
  })
  // the field in front: smooth, nearly black, a little haze where it meets the trees
  const field = (az: number) => 0.3 + 0.28 * Math.sin(az * RAD * 2.2 + 1) + 0.18 * Math.sin(az * RAD * 5.3)
  if (layerPath(field, 0.4)) {
    const gg = ctx.createLinearGradient(0, yh - 10, 0, h)
    gg.addColorStop(0, lit([20, 21, 28], [110, 142, 84])); gg.addColorStop(0.3, lit([12, 12, 16], [84, 116, 64])); gg.addColorStop(1, lit([6, 6, 8], [52, 78, 44]))
    ctx.fillStyle = gg; ctx.fill()
  }
  // compass letters on the ground, red like a planetarium's
  ctx.font = "500 22px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"
  ;(["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const).forEach((c, i) => {
    const p = toScreen(dirOf((i * Math.PI) / 4, -7), cam)
    if (!p || p.x < 20 || p.x > w - 20 || p.y > h - 10 || p.y < 10) return
    const k2 = ctx!; k2.fillStyle = c.length === 1 ? "rgba(214,84,70,.7)" : "rgba(214,84,70,.34)"; k2.font = c.length === 1 ? "500 22px system-ui, sans-serif" : "500 13px system-ui, sans-serif"; k2.fillText(c, p.x, p.y)
  })
}

function frame(now: number) {
  raf = requestAnimationFrame(frame)
  if (!ctx || !canvas) return
  if (now - lastProject > 4000) project()
  const t = now / 1000
  if (mode === "atlas") { drawAtlas(t); return }
  const px = ptr.inside ? ptr.x / w : -1, py = ptr.inside ? ptr.y / h : -1
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  // dim twinkles that lean away from the pointer
  for (const s of stars) {
    let op = s.base * (calm.matches ? 0.8 : 0.55 + 0.45 * Math.sin(t * s.speed * Math.PI * 2 + s.phase))
    let tx = 0, ty = 0, sc = 1
    if (ptr.inside) {
      const dx = s.nx - px, dy = s.ny - py, d = Math.hypot(dx, dy), inf = clamp(1 - d / PARALLAX_R, 0, 1)
      if (d > 0.001) { tx = (dx / d) * inf * PARALLAX; ty = (dy / d) * inf * PARALLAX }
      op *= 1 + inf * 0.55; sc = 1 + inf * 0.12
    }
    const x = s.nx * w + tx, y = s.ny * h + ty, r = (s.size * sc) / 2
    ctx.globalAlpha = clamp(op * 0.8, 0.04, 1)
    if (s.size > 1.6) { ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, 6.2832); ctx.fill() }
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill()
  }

  // Your Sky: the real stars overhead, looking straight up
  const hit = matchMedia("(pointer: coarse)").matches ? 30 : 15
  let best: Named | null = null, bestD = hit, bx = 0, by = 0
  const shown: { s: Named; x: number; y: number }[] = []
  for (const s of named) {
    if (!s.up || s.body === "sun" || s.body === "moon") continue
    let x = s.nx * w, y = s.ny * h
    if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue
    if (ptr.inside) {
      const dx = s.nx - px, dy = s.ny - py, d = Math.hypot(dx, dy), inf = clamp(1 - d / PARALLAX_R, 0, 1)
      if (d > 0.001) { x += (dx / d) * inf * PARALLAX; y += (dy / d) * inf * PARALLAX }
    }
    shown.push({ s, x, y })
    if (ptr.inside) { const dd = Math.hypot(x - ptr.x, y - ptr.y); if (dd < bestD) { best = s; bestD = dd; bx = x; by = y } }
  }
  if (best !== hovered) setLabel(best, bx, by); else if (best) setLabel(best, bx, by)
  for (const { s, x, y } of shown) {
    const horizon = clamp(s.alt / 10, 0.25, 1)
    const tw = calm.matches ? 0.9 : 0.85 + 0.15 * Math.sin(t * s.speed * Math.PI * 2 + s.phase)
    const on = s === hovered
    const r = (s.size / 2) * (on ? 1.35 : 1)
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * (on ? 7 : 5))
    g.addColorStop(0, `rgba(${s.tint},${(on ? 0.5 : 0.28) * horizon})`); g.addColorStop(1, `rgba(${s.tint},0)`)
    ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * (on ? 7 : 5), 0, 6.2832); ctx.fill()
    ctx.globalAlpha = clamp(tw * horizon * (on ? 1 : 0.95), 0.1, 1); ctx.fillStyle = `rgb(${s.tint})`; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill()
    if (on) {
      ctx.globalAlpha = 0.55; ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = 0.75
      ctx.beginPath(); ctx.arc(x, y, r + 7, 0, 6.2832); ctx.stroke()
      const flip = x > w - 190, low = y < 56, sx = x + (flip ? -(r + 7) * 0.7 : (r + 7) * 0.7), sy = low ? y + (r + 7) * 0.7 : y - (r + 7) * 0.7
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + (flip ? -9 : 9), sy + (low ? 9 : -9)); ctx.stroke()
    }
  }
  ctx.globalAlpha = 1
}

// ---- phones and tablets: the sky follows where the device points ----
// The back of the phone is the "camera": point it at the sky and that is the part of the sky you see. Laptops have no motion sensor a web page
// can read, so there the sky is turned by dragging. Safari asks for permission, and only from a tap, so the first tap on the page asks.
let motion = false // true once real readings have arrived
let motionOn = false
let compassOffset: number | null = null
function onOrient(e: DeviceOrientationEvent) {
  if (mode !== "atlas" || e.beta === null || e.gamma === null) return
  const ios = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading
  let alpha = e.alpha
  if (typeof ios === "number" && Number.isFinite(ios)) alpha = 360 - ios // iOS: alpha is relative, the compass heading is not
  else if (alpha === null) return
  const a = (alpha ?? 0) * RAD, b = e.beta * RAD, g = e.gamma * RAD
  // direction of the back of the device in (east, north, up): Rz(alpha) Rx(beta) Ry(gamma) applied to (0, 0, -1)
  const x = -Math.sin(g), y = Math.sin(b) * Math.cos(g), up = -Math.cos(b) * Math.cos(g)
  const east = Math.cos(a) * x - Math.sin(a) * y, north = Math.sin(a) * x + Math.cos(a) * y
  const az = Math.atan2(east, north), alt = Math.asin(clamp(up, -1, 1))
  motion = true
  let d = az - viewAz
  while (d > Math.PI) d -= 2 * Math.PI
  while (d < -Math.PI) d += 2 * Math.PI
  viewAz += d * 0.18; viewAlt += (clamp(alt, 8 * RAD, 86 * RAD) - viewAlt) * 0.18
  velAz = velAlt = 0
}
function listenMotion() {
  if (motionOn) return
  motionOn = true
  addEventListener("deviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation", onOrient as EventListener)
}
function enableMotion() {
  if (!("DeviceOrientationEvent" in window)) return
  const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }
  if (typeof D.requestPermission === "function") {
    // iOS: permission can only be asked for from a tap
    const ask = () => { void D.requestPermission!().then((r) => { if (r === "granted") listenMotion() }).catch(() => {}) }
    addEventListener("click", ask, { once: true })
  } else listenMotion()
}
function disableMotion() {
  if (!motionOn) return
  motionOn = false; motion = false
  removeEventListener("deviceorientationabsolute", onOrient as EventListener)
  removeEventListener("deviceorientation", onOrient as EventListener)
}

// ---- pointer: hover everywhere; in the atlas, drag to look around ----
function move(e: PointerEvent) {
  if (!layer) return
  const r = layer.getBoundingClientRect()
  ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top
  ptr.inside = ptr.x >= 0 && ptr.y >= 0 && ptr.x <= r.width && ptr.y <= r.height && !(e.target as Element | null)?.closest?.("dialog") // the sky stays still under a pop up
  if (mode !== "atlas") return
  if (drag) {
    const per = (110 * RAD) / w // radians of sky per pixel, so the sky follows the pointer
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y
    viewAz -= dx * per; viewAlt = clamp(viewAlt + dy * per, 6 * RAD, 86 * RAD)
    velAz = -dx * per; velAlt = dy * per
    drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY
  } else if (e.pointerType !== "touch") document.documentElement.style.cursor = ptr.inside && empty(e.target) ? (hovered ? "pointer" : "grab") : ""
}
function down(e: PointerEvent) {
  move(e)
  if (mode !== "atlas" || motion || e.button !== 0 || e.pointerType === "touch" || !ptr.inside || !empty(e.target)) return
  drag = { x: e.clientX, y: e.clientY, moved: 0 }
  velAz = velAlt = 0
  document.documentElement.style.cursor = "grabbing"
  document.documentElement.style.userSelect = "none"
}
function up(e: PointerEvent) {
  if (!drag) return
  const tap = drag.moved < 6
  drag = null
  document.documentElement.style.userSelect = ""
  document.documentElement.style.cursor = ptr.inside && empty(e.target) ? "grab" : ""
  if (tap) { velAz = velAlt = 0; if (hovered) window.open(`https://stellarium-web.org/skysource/${encodeURIComponent(hovered.name)}`, "_blank", "noopener,noreferrer") }
}
function leave() { ptr.inside = false }

function start(m: Mode) {
  if (!layer) return
  mode = m
  setLabel(null)
  if (!canvas) {
    canvas = document.createElement("canvas")
    canvas.setAttribute("aria-hidden", "true")
    layer.append(canvas)
    ctx = canvas.getContext("2d")
    addEventListener("resize", size)
    addEventListener("pointermove", move, { passive: true })
    addEventListener("pointerdown", down, { passive: true })
    addEventListener("pointerup", up)
    document.addEventListener("pointerleave", leave)
    document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0 } else if (layer.dataset.live) raf = requestAnimationFrame(frame) })
  }
  askLocation()
  size(); faceDefault(); viewAlt = defaultAlt(); velAz = velAlt = 0; drag = null
  if (m === "atlas") enableMotion(); else disableMotion()
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(frame)
}
function stop() { ctx?.clearRect(0, 0, canvas?.width ?? 0, canvas?.height ?? 0); disableMotion(); cancelAnimationFrame(raf); raf = 0; drag = null; setLabel(null); document.documentElement.style.cursor = ""; document.documentElement.style.userSelect = "" }

addEventListener("sky:on", (e) => start((e as CustomEvent<Mode>).detail))
addEventListener("sky:off", stop)
export {}
