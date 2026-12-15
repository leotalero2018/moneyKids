# Choose your path: starting activities from the map

A small addition to the adventure map (`2026-12-15-adventure-map-design.md`).

## Why
The map was meant to guide kids to complete activities, but it leads nowhere:
to find something to do, a kid has to go back to Inicio. The owner confirmed
that this is the gap to close. The goal is unchanged: make kids excited to do
more activities, like a game.

## Approaches
- **A. Tap your spot, a list slides up.** Simplest and complete, but it is the
  Inicio list in another place, and kids must discover the tap.
- **B. The trail splits into three activities (chosen by the owner).** Nothing
  hidden, choosing is the game, three pictures suit small kids. The app picks
  the three, so "Ver más" shows the rest.
- **C. A fixed challenge per stop.** Most like a quest, but one disliked
  activity blocks the kid, and it clashes with "any approved activity is a step".

## What it does
*(Everything below B itself is the builder's call, for the owner to check.)*

- **The fork:** between the avatar and the next stop the trail opens into up to
  three activities, each with its picture, title and price, ringed in its
  pillar colour. Tapping one opens the same screen as tapping it on Inicio.
- **Which three:** the activities Inicio offers, one per pillar where possible,
  the ones this kid has gone longest without doing first. The same three stay
  until the kid does one, so they never shuffle between visits.
- **Always one from Aprender (decided by the owner):** at least one of the
  three is a learning activity (pillar `learn`), the one this kid has gone
  longest without doing. An unfinished learning activity counts. The other
  places follow the rule above. Only when the family has no learning activity
  left to offer do other pillars fill all three.
- **Unfinished first:** a draft, a returned invoice or a counter-offer takes
  the first of the three places, marked ✏️, and opens that invoice. Only the
  newest one, so an old draft never hides the new ideas.
- **➕ Ver más:** a sheet on the map with every activity, plus "📷 Hice otra
  cosa" for something not on the list. No trip to Inicio.
- **Back to the map:** after sending an invoice started here, the kid returns
  to the map and sees the ⏳ on their avatar, not the invoice list.
- **While one waits for a parent** the fork stays, so they can do another.
- **During hops and parties** the fork is hidden, and appears on arrival.
- **Few activities:** one or two show as one or two paths; with none, the only
  path is "📷 Hice otra cosa".

## By age
- **5–8:** first tap reads the activity aloud, second tap chooses, as on
  Inicio. The pig asks a new line, "¿Qué camino quieres tomar?".
- **8–12:** one tap chooses; the pig speaks when tapped.
- **12–16:** same fork in the plain style, no pig.

## Constraints
- App only: no change to the server, the rules, steps or money.
- Works from the offline cache; Spanish and English; reduced motion respected.
- Inicio stays as it is.

## Not now
Anything to play on the map that does not lead to an activity.

## Left to the builder
Spacing, exact copy, the sheet's look, and how "started from the map" is
remembered on the way to the send button.
