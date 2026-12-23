# NC Navigator 0.8.9

An interactive city map window for **Foundry VTT V13**, for use with Cyberpunk RED – on **a map image you bring yourself**. Made for the map of the free *Night City Atlas* DLC by R. Talsorian Games.

**This module was made by Claude AI.**

**▶ [Watch the demo video](https://youtu.be/6V3HfpUpK2E)** (51 seconds)

[![Demo video on YouTube](https://img.youtube.com/vi/6V3HfpUpK2E/maxresdefault.jpg)](https://youtu.be/6V3HfpUpK2E)

![Route over the streets with distance and travel times](https://raw.githubusercontent.com/Dantocks/nc-navigator/main/docs/route.webp)

## Inspired by Night City · Interactive Map
NC Navigator is strongly inspired by **[Night City · Interactive Map](https://github.com/samroaleksej-bit/night-city-map)** by **Verlierboy** – thank you for the great idea and the groundwork!

The two modules have a different focus:
- **Night City · Interactive Map** is a whole living city: ready-made map and locations, random encounters, fixer gigs, shops and Night Markets, the Agent phone, terminals and much more.
- **NC Navigator** is deliberately much smaller. It focuses on exploring the map of Night City together, online or in person: finding places and districts, marking them for everybody, planning routes, and opening your own journals and battlemaps from the map.

## ⚠️ You bring the map
This module brings the **tools**, not the content. It contains **no map image, no locations, names or texts**. The 25 districts are there as zones with a letter and a colour. Before you can use it:
1. **Choose a map image** – open the window and click **Load Map**, or use Module Settings → *Map image*. It should be the map of the *Night City Atlas* (any resolution): the district zones are made for it. Another map works only if it shows the same section with the same proportions – otherwise the zones are in the wrong places.
2. **Choose a street map** – click **Load Street Map**; the routes follow it (see below). As long as the map image or the street map is missing, the window shows the setup and the chosen image lies greyed out behind it. The map and its district zones become active when both are there.
3. **Add your places** – right-click the map → **Add a place here**, or load a POI file you saved before.

![Setup screen: load map image and street map](https://raw.githubusercontent.com/Dantocks/nc-navigator/main/docs/setup.webp)

The two images show the same section – left the map, right the street map:

![Map image and street map](https://raw.githubusercontent.com/Dantocks/nc-navigator/main/docs/map-files.webp)

Only use map images you are allowed to use, and only share them where you may.

## Features
- **Open:** Token Controls (left toolbar) → map icon "NC Navigator", or a key binding of your choice in Configure Controls
- **Map:** drag to move, mouse wheel to zoom, right-click for the menu
- **Places** (GM): name, description, GM notes, categories, icon (from the category, chosen or an image of your own) and colour; hide them from players, move or delete them. Lines like `Nearby: The market` at the end of a description are shown as a list, as on the district cards (transit lines too)
- **Save / Load POIs** and **Save / Load Map** (GM): everything in files, for backups or to move to another world (see below)
- **Search and categories:** Bars & Clubs, Restaurants, Shops, Medical, Corporations, Gangs and more
- **Shared marks (live):** a click on a place marks it for everybody, in the user's colour; another click removes the mark (players need a GM online to remove other users' marks). Only want to read? **Right-click → Show info** (also *District* and *Line*) opens the card without marking anything. The switch **Not highlighted / Highlighted** on every card shows and changes the mark
- **Markers for everybody:** "I am here", "We are here" and any number of pins, with own name and symbol
- **Journal and Battlemap:** link a journal (or a page) and a scene to every place – GM right-click links, left-click opens
- **Routes:** distance and travel times on foot, by motorcycle, car, AV and by train, with the walks to and from the stations; show a route to all players. **Route to** without a start: the next click on the map is the start (or your *I am here* marker)
- **Transit lines (NCART):** load your own lines from an SVG file, show and hide them, with stations as places (see below)
- **Ping:** middle mouse pings the point for everybody who has the map open; Shift + middle mouse also centres their map on it
- **Hover highlight:** resting the mouse on a marked place or a marker makes it blink for everybody
- **Show to Players** (GM): opens the map for all players with the current view, selection, transit lines and route; **Close for Players** closes it again
- **Reset / Reset All:** Reset removes the marks and markers of the players, Reset All those of the GM as well. **Districts** and **NCART** stay as you left them when the window or Foundry is closed; the setting *Reset keeps Districts and NCART* also protects them from both buttons

![District card with categories, places, journal and battlemap buttons](https://raw.githubusercontent.com/Dantocks/nc-navigator/main/docs/district.webp)

*The screenshots show a filled-in map. Map, names and texts are not part of the module.*

## Installation
In Foundry: **Add-on Modules → Install Module**, paste this link into **Manifest URL** and click **Install**:

```
https://github.com/Dantocks/nc-navigator/releases/latest/download/module.json
```

Or by hand: unzip `nc-navigator_v0.8.9.zip` into Foundry's `Data/modules/` – it contains the folder `nc-navigator/`. Requires Foundry V13.

## Save and load
Eight buttons for the GM at the bottom of the overview in the side panel:

| Button | What it does |
|---|---|
| **Save POIs** | Saves all POIs in **one file**: places with texts, GM notes and categories, **the districts with their areas**, the transit lines with their stations, journal and battlemap links, the map width in km. |
| **Load POIs** | Loads such a file – **Add** to what you have or **Replace** your places, districts and transit lines (lines only if the file has some). |
| **Save Map** | Saves the map image as an ordinary image file. |
| **Load Map** | Loads a map image from your computer. It is stored in `Data/nc-navigator/`, so module updates do not touch it. |
| **Save Street Map** | Saves the street map for the routes as an ordinary image file. |
| **Load Street Map** | Loads a street map from your computer. |
| **Save Transit Lines** | Saves the transit lines as an SVG file. |
| **Load Transit Lines** | Loads transit lines from an SVG file, see below. |

Journal and battlemap links only work in the world they come from; links that do not exist in the current world are left out. Marks and markers of the players are not saved. Places and districts keep their relative position, so they fit a map image with the same section.

**Load Map** also takes the older map files (`.json`) that contain map image and street map together.

**The files contain your map and texts in full, including GM notes and hidden places.** Only share what you are allowed to share.

## Edit and create
- **Places:** open the card → **Edit**: name, description, GM notes, categories. The eraser next to a field deletes its text – a place may have no name and no description.
- **Icon of a place:** *Icon from category* takes the icon of its first category and follows it, or choose one from the list. **Own icon** shows an image of yours instead; with **Use the colour above for the own icon** it takes the colour of the place (made for icons in one colour, such as SVG files).
- **Picture:** shown on the card of the place, a click enlarges it. A POI file only contains the paths of icons and pictures, so pass the image files on as well.
- **Colours:** next to every colour is its hex code, to type or to copy.
- **New place:** button **New place** (toolbar or overview), then click on the map, or right-click the map.
- **Categories:** open one in the overview → **Edit** (name, icon) or **Delete** (its places stay). **New category** is in the overview.
- **Districts:** open one → **Edit** (name, description, facts, security level, colour) or **Delete texts** (name and texts go, the zone stays). The shape of a zone cannot be changed.

The district zones on the map react as soon as map image and street map are loaded.

## Delete
- **One place:** open its card → **Delete**. Works for every place, also for the numbered ones from a POI file.
- **All places:** Module Settings → **Delete all POIs** – on request names and texts of the districts as well; the zones, map and categories stay.

Both ask first. Deleted places only come back from a saved POI file.

## Settings
The settings are grouped in five sections that open and close; each user's open sections are remembered, and the search opens the sections with hits.

| Section | Setting | What it does |
|---|---|---|
| **Map** | **Map image** | Your map. Everybody sees the image chosen here. |
| | **Street map** | Needed for the routes and to make the map active, see below. |
| | **Transit lines** | Button: loads NCART or other lines from an SVG file, the same as *Load Transit Lines* in the map menu. |
| | **Map width (km)** | The scale, for distances and travel times (default 10 km). |
| **Display** | **Reset keeps Districts and NCART** | Reset and Reset All leave the two buttons as they are. For every user. |
| | **District zone strength** | How strongly the district zones are filled, for every user on their own screen (0–200 %, 0 = only outlines). |
| | **Hover strength** | How strongly a zone is filled (the outline stays) and a transit line glows under the mouse, for every user on their own screen (0–300 %). |
| | **Icon size when zoomed out** | Whether pins, stations and markers get smaller when you zoom out, in four steps, for every user on their own screen. |
| | **Blink delay** | How long the mouse has to rest before something blinks for everybody (0–2 s). |
| | **District colours** | Button: the colours of all districts in one list, each with a button back to the module's colour. |
| **Transit lines (NCART)** | **Transit line opacity** | How strongly the transit lines cover the map, for every user on their own screen (10–100 %). |
| | **Transit line width** | How wide the lines are, for every user on their own screen (30–200 %, 100 = as drawn). |
| | **Transit line hit area** | How close the mouse has to be before a line appears or can be clicked: 1 only the middle, 2 the coloured part, 3 the whole line with its outline and one pixel more. |
| **Travel times** | **Travel times** | *By distance* (length and speed) or *By district* (fixed minutes per district), see below. |
| | **Times per district** | Button: the minutes for every way to travel, by security level. |
| | **Train speed, Train stop, Change of trains** | For the travel times by train, see below. |
| | **Times per line** | Button: speed, stop and change for every single line. |
| **Remove** | **Remove map** | Button: removes map image and street map from this world – places, districts and transit lines stay. |
| | **Delete POIs** | Button: deletes all places with their texts and links, on request names and texts of the districts as well – zones and map stay. |

Both buttons ask first and offer to save before removing.

### Travel times by district
With **Travel times → By district** a route no longer counts kilometres: every district on its way adds a fixed number of minutes, depending on the security level of the district (heavy, medium or light). Speed, stops and changes of trains do not count then. Resting the mouse on a time in the route box shows how it adds up.
- **Distance | District "RAW"** in the route box switches between the two, only on your own screen. The setting is what everybody starts with.
- **This way of counting is very rough:** every district counts in full, even if the route only runs through a small part of it. Short ways therefore take far too long; *Distance* is the realistic one.
- By train every district counts once as well: with the time of the train where it runs, on foot only where you just walk.
- **The module brings no values.** Enter them under **Times per district** – from your sourcebook or your own.
- Every district counts once, also the ones where the route starts and ends. A corner that is only touched does not count.
- On foot, motorcycle, car and AV all count the districts of the shown route; the train counts those along its lines.
- A line can have fixed minutes per district of its own (**Times per line** or **Edit** on the line).
- **The security level of a district** is set on its card → **Edit**: heavy, medium, light or a text of your own, and *Hardened* if you like. The card then shows for example *Heavy (hardened)*. Hardened does not change the times; all custom levels share the column *Custom*.
- A dash instead of a time means that a value or a security level is missing; the GM sees which district it is.
- **Save POIs** saves the values as well.

### Street map
The routes follow the street map. It is an image with the **same section and proportions** as your map, in three colours:

| Colour | Meaning |
|---|---|
| White | Street |
| Grey (about 50 %) | Land – passable, but avoided |
| Black | Water or blocked |

Paint bridges white. About 1000–2000 px on the long side is enough; larger images are scaled down.

## Transit lines (NCART)
The module contains **no lines and no stations** – you load them from an SVG file, for example one you drew in Inkscape. After loading, they work like the districts: a line appears when the mouse is on it – on the map or in the list in the side panel. The button **NCART** in the toolbar shows all lines permanently, the eye in the list only that one. Resting the mouse on a line makes it blink – for everybody if you have switched the line on, otherwise only for you.

A click on a line – on the map or in the list – marks it for everybody and opens its card with description, stations, journal and battlemap; a marked line stays visible in the colour of who marked it and gets a tab at the top of the side panel, like a district (right-click on the tab: unmark). A line that lights up under the mouse takes the click, not the district below it. Another click removes the mark, **Reset** removes all. The GM can **Edit** name, colour and description there. If you load a changed SVG later, lines with the same layer name keep what you wrote. **Save POIs** saves the lines with all texts, stations and links, so one file is enough to pass everything on to another world. **Save Transit Lines** saves only the drawing, for editing it further in Inkscape. **Show to Players** passes on what you see.

**Stations are ordinary places** that belong to one or more lines: with description, GM notes, journal, battlemap, search, marks and routes. They appear as small dots in the colours of their lines, together with the line.
- **New station:** open the card of a line → **Add station** → click the map. If you click an existing station, it becomes a stop of this line as well.
- **From a place you already have:** **Edit** → tick its lines under *Station of transit lines*.
- Without transit lines the stations are shown as normal pins.

This is how the SVG has to look:
- **Every layer is one line.** The name of the layer is the name of the line, its colour comes from the drawing.
- **Stations** are optional: circles in the layer of their line become places when you load the file. The name of the object (Inkscape: *Object Properties → Label*) is the name of the station.
- **The position** comes from the map picture in the drawing, if there is one: put your map image into a layer of its own and draw on top of it. The picture itself is not loaded. Without a picture the page has to show the same section as your map.

### Routes by train
Plan a route between any two points. If the train is faster than walking, the route box lists its travel time next to the others, and the **train button** switches the map between the way over the streets and the way by train. The box shows every line of the ride, the number of stops and where to change.
- **To and from the stations** you walk over the streets (dotted on the map). The module tries the nearest stations and takes the connection with the shortest time altogether, walks included. If start or destination is a station itself, there is no walk.
- **Nothing to set up:** the module follows the drawn lines and finds out the order of the stations by itself. You can change trains at every station that belongs to several lines.
- **Lines without passengers**, for example freight: open the line → **Edit** → untick *Passengers can ride this line*.
- **Speed, stop and change times** are in the module settings (60 km/h, 1 minute per stop, 4 minutes per change to start with). Every line can have its own: **Times per line** in the settings, or open the line → **Edit**. Empty fields follow the settings.
- A shared route opens with the view you are looking at.

## Credits
- **Verlierboy** ([samroaleksej-bit on GitHub](https://github.com/samroaleksej-bit)) – author of [Night City · Interactive Map](https://github.com/samroaleksej-bit/night-city-map), the inspiration for this module: the interactive city map in its own window, the "We are here" marker and the travel times on routes come from there.
- **Code:** the street routing is closely modelled on Night City · Interactive Map – the street map in white, grey and black, the path search on it and the smoothing of the route.
- NC Navigator is a separate project, and Verlierboy is not involved in it. It contains no images or texts from that module.
- Icons: Font Awesome, as shipped with Foundry VTT.

## Legal
NC Navigator is unofficial content provided under the Homebrew Content Policy of R. Talsorian Games and is not approved or endorsed by RTG. This content references materials that are the property of R. Talsorian Games and its licensees.

The module is free. Its code is released under the [MIT License](LICENSE).
