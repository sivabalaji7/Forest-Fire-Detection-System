/* Forest Guard — Expanded Pure-Vector Regional Topographic Map
 * Zero internet required. Expansive world: viewBox 0 0 2400 2000.
 * All original core basin elements (S-01..S-12, BASE-01, 5 trails) are centered
 * with offset (+400, +600) and surrounded by lush extended forest, lakes, peaks,
 * secondary fire tracks, and 3 additional backcountry trail routes.
 */

window.FOREST_DATA = {
  map: {
    width: 2400,
    height: 2000
  },

  sector: {
    name: "SECTOR 04 · FOREST RIVER BASIN",
    unitsPerKm: 285,
    baseWalkSpeedKmh: 4.5
  },

  // Base station / Forest Campground (centered inside the expanded map)
  base: {
    id: "BASE-01",
    label: "FOREST CAMPGROUND",
    shortLabel: "CAMP",
    x: 1500,
    y: 925,
    coords: "22.4562°N · 78.3740°E",
    elevation: 618
  },

  // Elevation spot heights & named terrain features (revealed at LOD 1/2+)
  elevations: [
    { x: 1185, y: 795, label: "942m" },
    { x: 1160, y: 315, label: "1180m" },
    { x: 785, y: 855, label: "886m" },
    { x: 1580, y: 775, label: "824m" },
    { x: 1720, y: 950, label: "794m" },
    { x: 1190, y: 1290, label: "710m" },
    { x: 430, y: 1280, label: "692m" },
    { x: 2020, y: 690, label: "1045m" },
    { x: 1990, y: 1410, label: "812m" },
    { x: 640, y: 420, label: "1012m" },
    { x: 1380, y: 1680, label: "668m" },
    { x: 890, y: 1690, label: "755m" }
  ],

  // Map points of interest (shown progressively by LOD level)
  poi: [
    { id: "WT-N", x: 1160, y: 345, label: "Watchtower N", sub: "1180m", kind: "tower", minLod: 1 },
    { id: "WT-E", x: 2035, y: 735, label: "Ranger Outpost E", sub: "Helipad", kind: "ranger", minLod: 1 },
    { id: "FALLS", x: 565, y: 1095, label: "Cedar Falls", sub: "Cascade", kind: "water", minLod: 2 },
    { id: "OAK-GROVE", x: 1040, y: 1565, label: "Ancient Oak Grove", sub: "Shelter", kind: "camp", minLod: 2 },
    { id: "PASS-N", x: 1490, y: 390, label: "Highland Pass", sub: "985m", kind: "saddle", minLod: 2 },
    { id: "LAKE-NAME", x: 410, y: 845, label: "Emerald Lake", sub: "Freshwater", kind: "lake", minLod: 1 }
  ],

  // Eight distinct, interactive trail routes
  routes: [
    {
      id: "east-ridge",
      name: "East Ridge Trail",
      shortName: "East Ridge",
      color: "#38BDF8",
      glow: "rgba(56, 189, 248, 0.45)",
      distanceKm: 3.2,
      difficulty: "MODERATE",
      elevGain: "+295m",
      description: "Scenic switchback ridge climbing past S-03 and S-08 up to Scenic Lookout (S-07), descending via tight switchbacks to the S-04 river bridge.",
      sensors: ["S-01", "S-03", "S-08", "S-07", "S-04"],
      labelPos: { x: 915, y: 892, text: "East Ridge Trail", sub: "3.2 km", rotate: 6 }
    },
    {
      id: "canopy-loop",
      name: "Canopy Loop Trail",
      shortName: "Canopy Loop",
      color: "#F97316",
      glow: "rgba(249, 115, 22, 0.42)",
      distanceKm: 1.5,
      difficulty: "EASY–MOD",
      elevGain: "+140m",
      description: "Shaded forest loop linking S-02 by Forest River through S-06 and ascending to Scenic Lookout (S-07), then dropping back toward the bridge.",
      sensors: ["S-02", "S-06", "S-07", "S-04"],
      labelPos: { x: 1165, y: 982, text: "Canopy Loop Trail", sub: "1.5 km", rotate: 0 }
    },
    {
      id: "pine-hollow",
      name: "Pine Hollow Trail",
      shortName: "Pine Hollow",
      color: "#EF4444",
      glow: "rgba(239, 68, 68, 0.42)",
      distanceKm: 2.1,
      difficulty: "MODERATE",
      elevGain: "+185m",
      description: "Eastern perimeter arc looping north of Forest Campground past S-09 and down the pine ridge past S-11 to connect with Old Oak & River Bend.",
      sensors: ["S-04", "S-09", "S-11"],
      labelPos: { x: 1678, y: 758, text: "Pine Hollow Trail", sub: "2.1 km", rotate: 24 }
    },
    {
      id: "river-bend",
      name: "River Bend Path",
      shortName: "River Bend",
      color: "#EAB308",
      glow: "rgba(234, 179, 8, 0.40)",
      distanceKm: 1.2,
      difficulty: "EASY",
      elevGain: "+65m",
      description: "Gentle riverside trail weaving past S-05 and up to S-10 below the Picnic Area, curving south to join Old Oak Trail.",
      sensors: ["S-05", "S-10", "S-12"],
      labelPos: { x: 1458, y: 1162, text: "River Bend Path", sub: "1.2 km", rotate: 0 }
    },
    {
      id: "old-oak",
      name: "Old Oak Trail",
      shortName: "Old Oak",
      color: "#A855F7",
      glow: "rgba(168, 85, 247, 0.42)",
      distanceKm: 2.8,
      difficulty: "MODERATE",
      elevGain: "+160m",
      description: "Southern backcountry traverse starting from S-02 over the ridge past S-12, then hugging South Creek toward the eastern woods.",
      sensors: ["S-02", "S-12"],
      labelPos: { x: 1498, y: 1278, text: "Old Oak Trail", sub: "2.8 km", rotate: -10 }
    },
    {
      id: "north-summit",
      name: "North Summit Track",
      shortName: "North Summit",
      color: "#22D3EE",
      glow: "rgba(34, 211, 238, 0.36)",
      distanceKm: 3.6,
      difficulty: "HARD",
      elevGain: "+380m",
      description: "High-altitude alpine ridge connecting S-08 and S-09 up to Watchtower North (1180m) across Highland Pass.",
      sensors: ["S-08", "S-07", "S-09"],
      labelPos: { x: 1125, y: 495, text: "North Summit Track", sub: "3.6 km", rotate: -8 }
    },
    {
      id: "emerald-loop",
      name: "Emerald Lake Loop",
      shortName: "Emerald Lake",
      color: "#10B981",
      glow: "rgba(16, 185, 129, 0.38)",
      distanceKm: 2.9,
      difficulty: "EASY–MOD",
      elevGain: "+110m",
      description: "Peaceful western loop circling Emerald Lake and Cedar Falls, linking back into East Ridge near S-01 and S-03.",
      sensors: ["S-01", "S-03"],
      labelPos: { x: 455, y: 695, text: "Emerald Lake Loop", sub: "2.9 km", rotate: -6 }
    },
    {
      id: "south-gorge",
      name: "South Gorge Traverse",
      shortName: "South Gorge",
      color: "#F43F5E",
      glow: "rgba(244, 63, 94, 0.36)",
      distanceKm: 3.4,
      difficulty: "MODERATE",
      elevGain: "+210m",
      description: "Deep southern canyon route spanning Ancient Oak Grove, crossing South Creek, and climbing east to the Ranger Outpost.",
      sensors: ["S-12", "S-11"],
      labelPos: { x: 1565, y: 1545, text: "South Gorge Traverse", sub: "3.4 km", rotate: -11 }
    }
  ],

  // Secondary fire tracks & backcountry footpaths (progressively visible at LOD 2+)
  secondaryTracks: [
    "M 1160,345 C 1275,320 1390,340 1490,390 C 1630,455 1785,480 1945,565 C 2005,598 2025,660 2035,735",
    "M 1160,345 C 1020,300 835,345 685,455 C 545,560 445,625 425,755",
    "M 1720,950 C 1850,900 1935,815 2035,735",
    "M 1845,998 C 1945,1085 2010,1215 1985,1350 C 1960,1490 1835,1610 1690,1685",
    "M 670,1165 C 540,1255 435,1365 365,1520 C 315,1630 295,1755 280,1890",
    "M 1040,1565 C 885,1615 725,1690 580,1810",
    "M 1315,1420 C 1335,1560 1365,1710 1410,1890",
    "M 2035,735 C 2160,655 2255,585 2360,515",
    "M 1490,390 C 1545,250 1580,130 1615,-20",
    "M 640,420 C 510,315 355,235 195,155"
  ],

  // Rivers, creeks & Emerald Lake spanning the entire 2400x2000 world
  water: {
    mainRiver:
      "M -40,1820 C 120,1695 255,1510 380,1345 C 485,1210 565,1210 650,1152 C 730,1098 830,1115 945,1142 C 1055,1168 1170,1165 1265,1080 C 1330,1020 1360,940 1402,850 C 1445,758 1525,692 1655,658 C 1785,625 1895,525 2045,380 C 2165,265 2295,145 2440,25",
    southCreek:
      "M 1225,2040 C 1290,1820 1320,1580 1375,1375 C 1420,1265 1470,1265 1530,1245 C 1605,1218 1665,1175 1720,1105 C 1780,1030 1835,955 1925,922 C 2060,875 2245,865 2440,845",
    northStream:
      "M 1015,-20 C 1065,125 1130,245 1225,355 C 1315,460 1385,555 1425,675 C 1442,728 1448,785 1402,850",
    westCreek:
      "M -30,715 C 115,745 245,785 355,830 C 445,865 495,945 550,1035 C 585,1095 605,1140 650,1152",
    emeraldLake:
      "M 305,785 C 345,735 455,725 510,775 C 555,818 545,895 485,930 C 425,965 335,945 295,888 C 265,845 275,820 305,785 Z",
    mainLabelPos: { x: 1150, y: 1152, rotate: -10, text: "Forest River" }
  },

  // Wooden footbridges
  bridges: [
    { x: 1370, y: 918, angle: -62 },
    { x: 1625, y: 1218, angle: -34 },
    { x: 560, y: 1052, angle: 35 }
  ],

  // Topographic contour lines across the expanded 2400x2000 forest
  contours: [
    // North peak (Watchtower N 1180m)
    { d: "M 920,340 C 985,175 1295,165 1385,325 C 1455,455 1335,550 1165,540 C 995,530 870,465 920,340 Z", major: true },
    { d: "M 985,345 C 1035,235 1255,225 1320,335 C 1375,425 1280,488 1165,482 C 1045,475 950,425 985,345 Z", major: false },
    { d: "M 1055,345 C 1085,280 1215,275 1255,345 C 1285,398 1225,432 1160,428 C 1095,425 1035,392 1055,345 Z", major: true },

    // North-west massif
    { d: "M -30,360 C 165,245 435,225 655,345 C 795,420 845,565 735,630 C 575,720 265,645 -30,520", major: true },
    { d: "M 120,390 C 285,305 510,295 655,390 C 745,450 755,545 645,585 C 495,640 265,575 120,390 Z", major: false },

    // Central core basin contours
    { d: "M -30,760 C 180,695 360,725 560,675 C 760,625 910,750 1055,715 C 1185,685 1295,640 1405,595", major: true },
    { d: "M -30,965 C 165,915 355,955 565,945 C 745,935 895,885 1025,845", major: false },
    // Scenic Lookout summit rings
    { d: "M 1090,790 C 1115,710 1265,705 1300,795 C 1330,870 1245,900 1170,890 C 1105,880 1072,845 1090,790 Z", major: true },
    { d: "M 1130,795 C 1145,740 1240,738 1262,795 C 1282,845 1225,862 1175,856 C 1135,850 1118,828 1130,795 Z", major: false },
    // Eastern Pine Hollow hill rings
    { d: "M 1430,835 C 1535,720 1720,705 1815,815 C 1895,905 1875,1055 1770,1115 C 1655,1180 1470,1165 1415,1045 C 1375,955 1385,885 1430,835 Z", major: true },
    { d: "M 1495,855 C 1570,775 1695,765 1755,850 C 1805,920 1785,1030 1700,1068 C 1610,1108 1495,1085 1455,1000 C 1425,935 1445,900 1495,855 Z", major: false },

    // Far east ridge (Ranger Outpost)
    { d: "M 1835,545 C 1975,455 2205,495 2295,665 C 2365,800 2275,965 2125,985 C 1965,1005 1765,715 1835,545 Z", major: true },
    { d: "M 1925,605 C 2025,535 2180,565 2235,685 C 2280,785 2215,895 2105,908 C 1995,920 1870,715 1925,605 Z", major: false },

    // South-west & South Gorge contours
    { d: "M 225,1345 C 435,1210 685,1225 895,1325 C 1095,1420 1235,1455 1365,1435", major: true },
    { d: "M 355,1485 C 585,1370 845,1395 1045,1495 C 1185,1565 1295,1625 1415,1640", major: false },
    { d: "M 1495,1360 C 1695,1230 1985,1205 2225,1325 C 2355,1390 2415,1475 2440,1555", major: true },
    { d: "M 1595,1455 C 1765,1350 1985,1340 2165,1435 C 2285,1498 2355,1585 2415,1685", major: false },
    { d: "M 555,1745 C 835,1660 1125,1695 1385,1825 C 1585,1925 1785,1865 2045,1755", major: false },
    { d: "M 1720,1745 C 1915,1650 2145,1615 2440,1695", major: true }
  ],

  // Large regional forest shade zones (gives depth at zoomed-out overview!)
  canopyZones: [
    { d: "M 0,0 L 2400,0 L 2400,620 C 2050,610 1750,550 1400,590 C 980,640 520,540 0,680 Z", fill: "rgba(32, 68, 30, 0.34)" },
    { d: "M 1420,775 C 1580,695 1770,745 1825,910 C 1865,1035 1765,1165 1575,1150 C 1415,1135 1350,950 1420,775 Z", fill: "rgba(44, 84, 39, 0.38)" },
    { d: "M 0,1180 C 320,1080 650,1160 1050,1260 C 1350,1335 1780,1180 2400,1060 L 2400,2000 L 0,2000 Z", fill: "rgba(25, 54, 26, 0.36)" },
    { d: "M 80,650 C 340,560 660,640 710,890 C 750,1090 480,1200 180,1120 C 10,1070 -10,820 80,650 Z", fill: "rgba(28, 62, 34, 0.34)" },
    { d: "M 1830,490 C 2060,440 2320,520 2400,720 L 2400,1080 C 2150,1120 1920,1010 1845,840 C 1790,715 1775,555 1830,490 Z", fill: "rgba(34, 72, 34, 0.34)" }
  ],

  // Walkable Trail Graph Nodes (all sensors + junctions + landmarks)
  trailNodes: {
    "BASE-01": { x: 1500, y: 925 },
    "S-01": { x: 670, y: 1165 },
    "S-02": { x: 960, y: 1135 },
    "S-03": { x: 715, y: 1030 },
    "S-04": { x: 1395, y: 945 },
    "S-05": { x: 1355, y: 1160 },
    "S-06": { x: 1030, y: 1010 },
    "S-07": { x: 1185, y: 795 },
    "S-08": { x: 785, y: 855 },
    "S-09": { x: 1580, y: 775 },
    "S-10": { x: 1460, y: 1070 },
    "S-11": { x: 1720, y: 950 },
    "S-12": { x: 1190, y: 1290 },

    // Core junctions
    "J-ER-WEST": { x: 585, y: 1168 },
    "J-BR-WEST": { x: 1360, y: 912 },
    "J-CL-FORK": { x: 1060, y: 1048 },
    "J-CL-EAST": { x: 1255, y: 1030 },
    "J-CAMP-N": { x: 1428, y: 815 },
    "J-RB-START": { x: 1265, y: 1110 },
    "J-SE-CROSS": { x: 1580, y: 1165 },
    "J-OO-EAST": { x: 1845, y: 998 },

    // Extended backcountry nodes
    "WT-N": { x: 1160, y: 345 },
    "PASS-N": { x: 1490, y: 390 },
    "LAKE-W": { x: 265, y: 865 },
    "LAKE-N": { x: 425, y: 725 },
    "FALLS": { x: 565, y: 1095 },
    "OAK-GROVE": { x: 1040, y: 1565 },
    "SG-EAST": { x: 1885, y: 1420 },
    "WT-E": { x: 2035, y: 735 }
  },

  // Curved trail segments forming the graph edges
  trailSegments: [
    // Campground Dirt Access Path (Base -> S-04 Bridge)
    { id: "CA-1", route: "camp-access", a: "BASE-01", b: "S-04", km: 0.35, d: "M 1500,925 Q 1445,955 1395,945" },
    { id: "CA-2", route: "camp-access", a: "S-04", b: "J-BR-WEST", km: 0.12, d: "M 1395,945 Q 1376,928 1360,912" },

    // EAST RIDGE TRAIL (Blue/Cyan — 3.2 km)
    { id: "ER-1", route: "east-ridge", a: "J-ER-WEST", b: "S-03", km: 0.7, d: "M 585,1168 C 565,1105 655,1065 715,1030" },
    { id: "ER-2", route: "east-ridge", a: "S-03", b: "S-08", km: 0.75, d: "M 715,1030 C 715,990 590,1015 608,950 C 628,880 715,870 785,855" },
    { id: "ER-3", route: "east-ridge", a: "S-08", b: "S-07", km: 1.0, d: "M 785,855 C 845,895 945,902 1028,882 C 1102,865 1125,805 1185,795" },
    { id: "ER-4", route: "east-ridge", a: "S-07", b: "J-BR-WEST", km: 0.75, d: "M 1185,795 C 1235,805 1245,870 1265,890 C 1285,910 1305,858 1325,892 C 1342,920 1348,925 1360,912" },
    { id: "ER-S01", route: "east-ridge", a: "S-01", b: "J-ER-WEST", km: 0.25, d: "M 670,1165 Q 628,1155 585,1168" },

    // CANOPY LOOP TRAIL (Amber/Orange — 1.5 km)
    { id: "CL-1", route: "canopy-loop", a: "S-02", b: "J-CL-FORK", km: 0.32, d: "M 960,1135 C 985,1095 1028,1082 1060,1048" },
    { id: "CL-2", route: "canopy-loop", a: "J-CL-FORK", b: "S-06", km: 0.18, d: "M 1060,1048 C 1042,1032 1030,1022 1030,1010" },
    { id: "CL-3", route: "canopy-loop", a: "S-06", b: "S-07", km: 0.45, d: "M 1030,1010 C 1060,940 1135,910 1178,888 C 1208,872 1205,822 1185,795" },
    { id: "CL-4", route: "canopy-loop", a: "J-CL-FORK", b: "J-CL-EAST", km: 0.32, d: "M 1060,1048 C 1115,1032 1165,1055 1255,1030" },
    { id: "CL-5", route: "canopy-loop", a: "J-CL-EAST", b: "J-BR-WEST", km: 0.38, d: "M 1255,1030 C 1292,1018 1305,965 1320,935 C 1332,912 1345,915 1360,912" },

    // PINE HOLLOW TRAIL (Coral/Red — 2.1 km)
    { id: "PH-N", route: "pine-hollow", a: "S-04", b: "J-CAMP-N", km: 0.45, d: "M 1395,945 C 1395,885 1405,845 1428,815" },
    { id: "PH-1", route: "pine-hollow", a: "J-CAMP-N", b: "S-09", km: 0.52, d: "M 1428,815 C 1475,805 1535,795 1580,775" },
    { id: "PH-2", route: "pine-hollow", a: "S-09", b: "S-11", km: 0.65, d: "M 1580,775 C 1650,785 1715,845 1720,950" },
    { id: "PH-3", route: "pine-hollow", a: "S-11", b: "J-SE-CROSS", km: 0.58, d: "M 1720,950 C 1720,1025 1635,1080 1580,1165" },

    // RIVER BEND PATH (Yellow/Gold — 1.2 km)
    { id: "RB-1", route: "river-bend", a: "J-RB-START", b: "S-05", km: 0.30, d: "M 1265,1110 C 1298,1130 1328,1152 1355,1160" },
    { id: "RB-2", route: "river-bend", a: "S-05", b: "S-10", km: 0.35, d: "M 1355,1160 C 1395,1140 1425,1095 1460,1070" },
    { id: "RB-3", route: "river-bend", a: "S-10", b: "J-SE-CROSS", km: 0.35, d: "M 1460,1070 C 1498,1110 1552,1115 1580,1165" },
    { id: "RB-4", route: "river-bend", a: "J-SE-CROSS", b: "S-12", km: 0.55, d: "M 1580,1165 C 1505,1230 1370,1265 1265,1295 C 1235,1305 1212,1298 1190,1290" },
    { id: "RB-LNK", route: "camp-access", a: "S-04", b: "J-RB-START", km: 0.52, d: "M 1395,945 C 1405,1010 1350,1068 1265,1110" },

    // OLD OAK TRAIL (Purple/Violet — 2.8 km)
    { id: "OO-1", route: "old-oak", a: "S-02", b: "S-12", km: 0.92, d: "M 960,1135 C 950,1225 1055,1315 1190,1290" },
    { id: "OO-2", route: "old-oak", a: "S-12", b: "J-SE-CROSS", km: 0.98, d: "M 1190,1290 C 1265,1325 1375,1312 1445,1250 C 1505,1195 1540,1182 1580,1165" },
    { id: "OO-3", route: "old-oak", a: "J-SE-CROSS", b: "J-OO-EAST", km: 0.90, d: "M 1580,1165 C 1655,1142 1720,1095 1775,1050 C 1805,1025 1825,1008 1845,998" },

    // NORTH SUMMIT TRACK (Aqua/Cyan — 3.6 km)
    { id: "NS-1", route: "north-summit", a: "S-08", b: "WT-N", km: 1.45, d: "M 785,855 C 775,685 885,540 1015,445 C 1075,400 1120,375 1160,345" },
    { id: "NS-2", route: "north-summit", a: "WT-N", b: "PASS-N", km: 0.95, d: "M 1160,345 C 1275,325 1385,355 1490,390" },
    { id: "NS-3", route: "north-summit", a: "PASS-N", b: "S-09", km: 1.20, d: "M 1490,390 C 1545,515 1595,635 1580,775" },

    // EMERALD LAKE LOOP (Emerald — 2.9 km)
    { id: "EL-1", route: "emerald-loop", a: "J-ER-WEST", b: "FALLS", km: 0.35, d: "M 585,1168 C 575,1140 572,1118 565,1095" },
    { id: "EL-2", route: "emerald-loop", a: "FALLS", b: "LAKE-W", km: 0.95, d: "M 565,1095 C 445,1055 295,1010 265,865" },
    { id: "EL-3", route: "emerald-loop", a: "LAKE-W", b: "LAKE-N", km: 0.65, d: "M 265,865 C 255,765 325,715 425,725" },
    { id: "EL-4", route: "emerald-loop", a: "LAKE-N", b: "S-08", km: 0.95, d: "M 425,725 C 545,735 665,795 785,855" },

    // SOUTH GORGE TRAVERSE (Rose — 3.4 km)
    { id: "SG-1", route: "south-gorge", a: "S-12", b: "OAK-GROVE", km: 0.95, d: "M 1190,1290 C 1155,1410 1095,1485 1040,1565" },
    { id: "SG-2", route: "south-gorge", a: "OAK-GROVE", b: "SG-EAST", km: 1.55, d: "M 1040,1565 C 1225,1630 1485,1615 1675,1525 C 1765,1482 1830,1450 1885,1420" },
    { id: "SG-3", route: "south-gorge", a: "SG-EAST", b: "J-OO-EAST", km: 0.90, d: "M 1885,1420 C 1940,1265 1905,1125 1845,998" },
    { id: "SG-4", route: "south-gorge", a: "J-OO-EAST", b: "WT-E", km: 0.85, d: "M 1845,998 C 1930,925 2005,845 2035,735" }
  ],

  // 12 Environmental Mesh Sensors centered in the expanded 2400x2000 forest
  sensors: [
    {
      id: "S-01", zone: "Forest River West", x: 670, y: 1165,
      coords: "22.4442°N · 78.3485°E", elev: 604,
      temp: 27.6, hum: 64, smoke: 13, wind: "9 SW", soil: 52, batt: 94, rssi: -63,
      status: "ok", hops: ["S-01", "S-02", "S-04", "BASE-01"], neighbors: ["S-02", "S-03"]
    },
    {
      id: "S-02", zone: "River Fork Crossing", x: 960, y: 1135,
      coords: "22.4460°N · 78.3592°E", elev: 618,
      temp: 28.1, hum: 62, smoke: 14, wind: "10 W", soil: 49, batt: 91, rssi: -61,
      status: "ok", hops: ["S-02", "S-04", "BASE-01"], neighbors: ["S-01", "S-06", "S-04", "S-12"]
    },
    {
      id: "S-03", zone: "East Ridge Switchback", x: 715, y: 1030,
      coords: "22.4518°N · 78.3504°E", elev: 726,
      temp: 28.9, hum: 58, smoke: 18, wind: "12 NW", soil: 44, batt: 85, rssi: -71,
      status: "ok", hops: ["S-03", "S-08", "S-07", "S-04", "BASE-01"], neighbors: ["S-01", "S-08", "S-06"]
    },
    {
      id: "S-04", zone: "Campground Bridge", x: 1395, y: 945,
      coords: "22.4558°N · 78.3712°E", elev: 612,
      temp: 27.8, hum: 60, smoke: 15, wind: "9 NE", soil: 47, batt: 98, rssi: -52,
      status: "ok", hops: ["S-04", "BASE-01"], neighbors: ["BASE-01", "S-02", "S-05", "S-07", "S-09", "S-10"]
    },
    {
      id: "S-05", zone: "River Bend South", x: 1355, y: 1160,
      coords: "22.4446°N · 78.3698°E", elev: 628,
      temp: 29.4, hum: 55, smoke: 19, wind: "11 E", soil: 45, batt: 82, rssi: -64,
      status: "ok", hops: ["S-05", "S-10", "BASE-01"], neighbors: ["S-04", "S-10", "S-12"]
    },
    {
      id: "S-06", zone: "Canopy Loop West", x: 1030, y: 1010,
      coords: "22.4530°N · 78.3616°E", elev: 758,
      temp: 28.4, hum: 56, smoke: 16, wind: "13 NW", soil: 42, batt: 87, rssi: -68,
      status: "ok", hops: ["S-06", "S-07", "S-04", "BASE-01"], neighbors: ["S-02", "S-03", "S-07"]
    },
    {
      id: "S-07", zone: "Scenic Lookout Peak", x: 1185, y: 795,
      coords: "22.4648°N · 78.3662°E", elev: 942,
      temp: 30.8, hum: 44, smoke: 22, wind: "16 NE", soil: 33, batt: 89, rssi: -66,
      status: "ok", hops: ["S-07", "S-04", "BASE-01"], neighbors: ["S-04", "S-06", "S-08", "S-09"]
    },
    {
      id: "S-08", zone: "East Ridge Crest", x: 785, y: 855,
      coords: "22.4614°N · 78.3526°E", elev: 886,
      temp: 27.2, hum: 51, smoke: 15, wind: "15 NW", soil: 38, batt: 90, rssi: -74,
      status: "ok", hops: ["S-08", "S-07", "S-04", "BASE-01"], neighbors: ["S-03", "S-07"]
    },
    {
      id: "S-09", zone: "Pine Hollow North", x: 1580, y: 775,
      coords: "22.4660°N · 78.3788°E", elev: 824,
      temp: 29.1, hum: 46, smoke: 17, wind: "17 N", soil: 36, batt: 95, rssi: -69,
      status: "ok", hops: ["S-09", "S-04", "BASE-01"], neighbors: ["BASE-01", "S-04", "S-07", "S-11"]
    },
    {
      id: "S-10", zone: "Picnic Area South", x: 1460, y: 1070,
      coords: "22.4494°N · 78.3732°E", elev: 652,
      temp: 28.5, hum: 57, smoke: 16, wind: "10 SE", soil: 44, batt: 92, rssi: -56,
      status: "ok", hops: ["S-10", "BASE-01"], neighbors: ["BASE-01", "S-04", "S-05", "S-11"]
    },
    {
      id: "S-11", zone: "Pine Hollow East", x: 1720, y: 950,
      coords: "22.4556°N · 78.3845°E", elev: 794,
      temp: 30.2, hum: 42, smoke: 21, wind: "18 NE", soil: 31, batt: 79, rssi: -67,
      status: "ok", hops: ["S-11", "BASE-01"], neighbors: ["BASE-01", "S-09", "S-10"]
    },
    {
      id: "S-12", zone: "Old Oak South Ridge", x: 1190, y: 1290,
      coords: "22.4372°N · 78.3665°E", elev: 710,
      temp: 29.0, hum: 48, smoke: 18, wind: "13 S", soil: 39, batt: 86, rssi: -72,
      status: "ok", hops: ["S-12", "S-05", "S-10", "BASE-01"], neighbors: ["S-02", "S-05"]
    }
  ],

  presets: {
    "fire-s07": "FG|ALERT|S-07|FIRE|T:48.4|H:11|SMK:428|W:29NE",
    "heat-s11": "FG|WARN|S-11|HEAT|T:41.8|H:18|SMK:84|W:24NE",
    "smoke-s03": "FG|ALERT|S-03|SMOKE|T:39.5|H:22|SMK:312|W:21W",
    "wind-s09": "FG|WARN|S-09|WIND|T:33.2|H:25|SMK:48|W:44N"
  }
};
