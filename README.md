# NC Navigator 0.2.1

An interactive city map window for **Foundry VTT V13**, for use with Cyberpunk RED – on **a map image you bring yourself**. Made for the map of the free *Night City Atlas* DLC by R. Talsorian Games.

**This module was made by Claude AI.**

![Route over the streets with distance and travel times](https://raw.githubusercontent.com/Dantocks/nc-navigator/main/docs/route.webp)

## Inspired by Night City · Interactive Map
NC Navigator is strongly inspired by **[Night City · Interactive Map](https://github.com/samroaleksej-bit/night-city-map)** by **Verlierboy** – thank you for the great idea and the groundwork!

The two modules have a different focus:
- **Night City · Interactive Map** is a whole living city: ready-made map and locations, random encounters, fixer gigs, shops and Night Markets, the Agent phone, terminals and much more.
- **NC Navigator** is deliberately much smaller. It concentrates on the essentials for working with the map of Night City at the table: finding places and districts, marking them together, planning routes, and opening your own journals and battlemaps from the map.

If you want the full experience out of the box, have a look at Verlierboy's module. If you just want a lean map for your own places and notes, NC Navigator may be the right fit.

## ⚠️ You bring the map
This module brings the **tools**, not the content. It contains **no map image, no locations, names or texts**. The 25 districts are there as zones with a letter and a colour. Before you can use it:
1. **Choose a map image** – open the window and click **Load Map**, or use Module Settings → *Map image*. It should be the map of the *Night City Atlas* (any resolution): the district zones are made for it. Another map works only if it shows the same section with the same proportions – otherwise the zones are in the wrong places.
2. **Add your places** – right-click the map → **Add a place here**, or load a POI file you saved before.
3. **Choose a street map** – click **Load Street Map**; the routes follow it (see below). As long as the map image or the street map is missing, the window shows the setup and the chosen image lies greyed out behind it. The map and its district zones become active when both are there.

![Setup screen: load map image and street map](https://raw.githubusercontent.com/Dantocks/nc-navigator/main/docs/setup.webp)

The two images show the same section – left the map, right the street map:

![Map image and street map](https://raw.githubusercontent.com/Dantocks/nc-navigator/main/docs/map-files.webp)

Only use map images you are allowed to use, and only share them where you may.

## Features
- **Open:** Token Controls (left toolbar) → map icon "NC Navigator", or a key binding of your choice in Configure Controls
- **Map:** drag to move, mouse wheel to zoom, right-click for the menu
- **Places** (GM): name, description, GM notes, categories, icon and colour; hide them from players, move or delete them
- **Save / Load POIs** and **Save / Load Map** (GM): everything in files, for backups or to move to another world (see below)
- **Search and categories:** Bars & Clubs, Restaurants, Shops, Medical, Corporations, Gangs and more
- **Shared marks (live):** a click on a place marks it for everybody, in the user's colour; another click removes the mark (players need a GM online to remove other users' marks)
- **Markers for everybody:** "I am here", "We are here" and any number of pins, with own name and symbol
- **Journal and Battlemap:** link a journal (or a page) and a scene to every place – GM right-click links, left-click opens
- **Routes:** distance and travel times on foot, by motorcycle, car and AV; show a route to all players
- **Ping:** middle mouse pings the point for everybody who has the map open; Shift + middle mouse also centres their map on it
- **Hover highlight:** resting the mouse on a marked place or a marker makes it blink for everybody
- **Show to Players** (GM): opens the map for all players with the current view, selection and route; **Close for Players** closes it again
- **Reset / Reset All:** removes marks and markers

![District card with categories, places, journal and battlemap buttons](https://raw.githubusercontent.com/Dantocks/nc-navigator/main/docs/district.webp)

*The screenshots show a filled-in map. Map, names and texts are not part of the module.*

## Installation
In Foundry: **Add-on Modules → Install Module**, paste this link into **Manifest URL** and click **Install**:

```
https://github.com/Dantocks/nc-navigator/releases/latest/download/module.json
```

Or by hand: unzip `nc-navigator_v0.2.1.zip` into Foundry's `Data/modules/` – it contains the folder `nc-navigator/`. Requires Foundry V13.

## Save and load
Six buttons for the GM at the bottom of the overview in the side panel:

| Button | What it does |
|---|---|
| **Save POIs** | Saves all POIs in **one file**: places with texts, GM notes and categories, **the districts with their areas**, journal and battlemap links, the map width in km. |
| **Load POIs** | Loads such a file – **Add** to what you have or **Replace** your places and districts. |
| **Save Map** | Saves the map image as an ordinary image file. |
| **Load Map** | Loads a map image from your computer. It is stored in `Data/nc-navigator/`, so module updates do not touch it. |
| **Save Street Map** | Saves the street map for the routes as an ordinary image file. |
| **Load Street Map** | Loads a street map from your computer. |

Journal and battlemap links only work in the world they come from; links that do not exist in the current world are left out. Marks and markers of the players are not saved. Places and districts keep their relative position, so they fit a map image with the same section.

**Load Map** also takes the older map files (`.json`) that contain map image and street map together.

**The files contain your map and texts in full, including GM notes and hidden places.** Only share what you are allowed to share.

## Edit and create
- **Places:** open the card → **Edit**: name, description, GM notes, categories. The eraser next to a field deletes its text – a place may have no name and no description.
- **New place:** button **New place** (toolbar or overview), then click on the map, or right-click the map.
- **Categories:** open one in the overview → **Edit** (name, icon) or **Delete** (its places stay). **New category** is in the overview.
- **Districts:** open one → **Edit** (name, description, facts, colour) or **Delete texts** (name and texts go, the zone stays). The shape of a zone cannot be changed.

The district zones on the map react as soon as map image and street map are loaded.

## Delete
- **One place:** open its card → **Delete**. Works for every place, also for the numbered ones from a POI file.
- **All places:** Module Settings → **Delete all POIs** – on request names and texts of the districts as well; the zones, map and categories stay.

Both ask first. Deleted places only come back from a saved POI file.

## Settings
| Setting | What it does |
|---|---|
| **Map image** | Your map. Everybody sees the image chosen here. |
| **Street map for routes** | Needed for the routes and to make the map active, see below. |
| **Hover highlight delay** | How long the mouse has to rest before something blinks for everybody (0–2 s). |
| **Map width (km)** | The scale, for distances and travel times (default 10 km). |
| **Remove current map** | Button: removes map image and street map from this world – places and districts stay. |
| **Delete all POIs** | Button: deletes all places with their texts and links, on request names and texts of the districts as well – zones and map stay. |

Both buttons ask first and offer to save before removing.

### Street map
The routes follow the street map. It is an image with the **same section and proportions** as your map, in three colours:

| Colour | Meaning |
|---|---|
| White | Street |
| Grey (about 50 %) | Land – passable, but avoided |
| Black | Water or blocked |

Paint bridges white. About 1000–2000 px on the long side is enough; larger images are scaled down.

## Credits
- **Verlierboy** ([samroaleksej-bit on GitHub](https://github.com/samroaleksej-bit)) – author of [Night City · Interactive Map](https://github.com/samroaleksej-bit/night-city-map), the inspiration for this module: the interactive city map in its own window, the "We are here" marker and the travel times on routes come from there.
- **Code:** the street routing is closely modelled on Night City · Interactive Map – the street map in white, grey and black, the path search on it and the smoothing of the route.
- NC Navigator is a separate project, and Verlierboy is not involved in it. It contains no images or texts from that module.
- Icons: Font Awesome, as shipped with Foundry VTT.

## Legal
NC Navigator is unofficial content provided under the Homebrew Content Policy of R. Talsorian Games and is not approved or endorsed by RTG. This content references materials that are the property of R. Talsorian Games and its licensees.

The module is free. Its code is released under the [MIT License](LICENSE).
