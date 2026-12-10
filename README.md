# Between Two Pages

**Two pages. Two realities. One impossible connection.**

A surrealist AR puzzle book for SPECS, inspired by René Magritte and Belgian surrealism.

*SPECS Hack: Brussels '26 — Ceci n’est pas une Lens*

## Concept

Between Two Pages transforms a physical illustrated book into an interactive augmented reality experience.

Each double-page spread presents two contrasting realities governed by interconnected rules. Wearing SPECS, players reach into the illustrations and manipulate virtual objects, discovering how actions on one page transform the other.

The player solves visual paradoxes by experimenting with impossible relationships between objects, reflections, elements, and time.

Rather than recreating surrealist paintings in AR, we make surrealism itself a game mechanic.

## Gameplay

- Open a physical illustrated book.
- Grab, move, and rotate virtual objects using natural hand gestures.
- Discover cause-and-effect relationships across opposing pages.
- Resolve visual paradoxes through experimentation.
- Carry objects between chapters and turn the page to progress.

The physical book is the interface. The player's hands are the controllers.

## Four Worlds

### I. Elective Affinities

Two interconnected birdcages behave inversely: opening one closes the other. The player must protect an egg while freeing a trapped bird.

### II. The Treachery of Reflection

A mirror reveals an otherwise inaccessible object. Manipulating its reflection changes physical reality, allowing the player to overcome an impossible obstruction.

### III. Flame and Frost

Two mirrored figures embrace a shared ivory baluster. One is surrounded by fire, the other imprisoned by ice. The player redirects heat between the pages to free both figures.

### IV. The Empire of Time

Day and night occupy opposing pages, with time flowing in opposite directions. The player must preserve an event in one timeline while manipulating the other, ultimately allowing both realities to coexist.

## Why SPECS?

The experience depends on the coexistence of physical and digital reality:

- **Spatial registration:** Virtual objects are anchored to printed illustrations.
- **Hand tracking:** Players directly manipulate objects within the artwork.
- **Cross-page interactions:** Actions produce continuous consequences across physical surfaces.
- **Physical page turns:** The book drives narrative progression.
- **Spatial audio:** Sound reinforces interactions and transformations.

Printed artwork provides the visual foundation, while AR introduces dynamic elements that defy its physical constraints.

## Technical Architecture

Built with Lens Studio, TypeScript, and Interaction Kit.

| System | Responsibility |
|---|---|
| Book Registration | Align AR content with physical pages |
| Hand Interaction | Grabbing, translation, and rotation |
| Puzzle Engine | Shared state, constraints, and objectives |
| Spatial Rendering | Animated objects and visual effects |
| Chapter Management | Page recognition and progression |

Interconnected objects derive their behavior from a shared state, ensuring consistent, real-time transformations across both pages.

## Hackathon Scope

- [ ] Physical illustrated book with registered AR content.
- [ ] Reliable hand-driven object manipulation.
- [ ] Real-time cross-page interactions.
- [ ] At least one polished, fully playable puzzle.
- [ ] Persistent objects travelling between chapters.
- [ ] Additional spreads as time permits.

## Ceci n’est pas une Lens

Magritte challenged the distinction between an object and its representation. Between Two Pages extends that idea into spatial computing by allowing players to manipulate representations that change the reality around them.

**Surrealism you can touch.**