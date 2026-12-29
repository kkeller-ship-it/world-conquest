# World-Conquest

Rundenbasiertes Strategiespiel im Browser, angelehnt an das klassische Amiga-Spiel *Empire: Wargame of the Century*. Du spielst Blau gegen ein bis fünf Computergegner, erkundest eine prozedural erzeugte Welt und eroberst Städte.

## Start

Voraussetzung: Node.js 22 oder neuer.

```bash
npm install
npm run dev
```

Danach die angezeigte lokale Adresse im Browser öffnen.

Produktionsbuild:

```bash
npm run build
npm run preview
```

Tests:

```bash
npm test
```

## Spielstart

- Kartengröße: Klein 40×25, Mittel 60×40, Groß 100×60
- Computergegner: 1 bis 5
- Jeder Spieler startet mit einer eigenen Küstenstadt auf einer eigenen Insel oder einem eigenen Kontinent

## Steuerung

- Pfeiltasten oder Numpad: Einheit in acht Richtungen bewegen
- `Space` oder `5`: Warten
- `S`: Wache
- `G`: Go-To, danach Zielfeld anklicken
- Linksklick: Einheit wählen, Nachbarfeld ziehen, entferntes Feld als Marschziel
- Karte ziehen: rechte Maustaste, mittlere Maustaste oder Umschalt+Ziehen
- Minikarte: Ansicht verschieben
- `Runde beenden`: Zug abgeben, danach ziehen die Computergegner

## Einheiten

| Kürzel | Einheit | Bauzeit | Bewegung | HP | Hinweise |
| --- | --- | --- | --- | --- | --- |
| A | Armee | 6 | 1 | 1 | Einzige Einheit, die Städte erobert |
| F | Jäger | 12 | 8 | 1 | Treibstoff 32, landet in Stadt oder auf Träger |
| P | Patrouillenboot | 15 | 4 | 1 | Nur Wasser |
| D | Zerstörer | 24 | 2 | 3 | Nur Wasser |
| T | Transporter | 30 | 2 | 1 | Bis zu 6 Armeen |
| S | U-Boot | 30 | 2 | 2 | Stark gegen Kreuzer, Träger, Schlachtschiff |
| C | Kreuzer | 40 | 2 | 8 | Nur Wasser |
| V | Flugzeugträger | 50 | 2 | 8 | Bis zu 8 Jäger |
| B | Schlachtschiff | 60 | 2 | 12 | Stärkstes Kriegsschiff |

Neutrale Städte werden nur von Armeen eingenommen, mit 50 % Erfolg. Scheitert der Angriff, ist die Armee verloren. Beschädigte Schiffe reparieren in eigenen Städten 1 HP pro Runde.

## Technik

TypeScript, HTML5 Canvas und Vite. Karte, Einheiten und Oberfläche werden ohne externe Bilddateien gezeichnet. Sounds entstehen über die Web-Audio-API.
