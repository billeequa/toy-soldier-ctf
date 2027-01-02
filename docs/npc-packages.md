# Map-specific NPC behavior

Set `npcPackage` on a map definition to an object with any of the hooks below. Maps without a package keep the standard AI. The package is shared, so keep per-soldier state in `bot.mapState`. The bot resets it on each spawn.

| Hook | Return value |
| --- | --- |
| `reserveInfantry(bot, teamSlot, engine)` | Return true to keep this soldier on foot instead of volunteering for vehicles, artillery or drones. Team slots start at zero. |
| `reserveRunners` | Set true to allow the infantry reservation hook for CTF runners before they pick up a flag. |
| `boardingApproach(soldier, vehicle)` | Return a waypoint to reach on foot before approaching a vehicle, or null for direct boarding. |
| `gunboatWaypoint(boat, lookAheadZ)` | Return a steering target with world X and Z coordinates to override the river route. |
| `updateInfantry(bot, dt, engine, teamSlot, reserved, enemyDistance)` | Return true after handling movement and updating the soldier once for this tick. Return false to let regular combat and movement continue. This hook can also react to nearby enemies for unreserved infantry. |
| `tankDriveVector(tank, terrain)` | Return a world-space displacement `{ x, z }` toward the next waypoint. The tank brakes within 12 metres. Return null for ordinary navigation. |
| `tankTargetScore(tank, enemy, range)` | Lower scores are preferred. The normal range and visibility checks still apply. The default score is distance in metres. |

Infantry orders and flag carrying take precedence over the infantry hook. Use positions from the bot's visible target or a remembered sighting when choosing a local combat action.

## Existing examples

Flanders Field opts into `trenchAssault` in `src/world/FlandersField.js`. Its lanes and firing lines use authored map coordinates. The package expects a scaled map with `trenchProfile(x,z)`, `inTrench(x,z)`, and opposing bases on the Z axis. A trench profile alone does not activate assaults.

Petra defines its own tank routing and target scoring in `src/world/Petra.js`. It leaves infantry combat to the existing cover and resupply logic.

Helicopter Carrier uses `carrierAssault` for lower-deck, hangar, catwalk, exterior and flight-deck approaches. Reserved infantry yield to combat and flag emergencies. Boat crews approach from the lower quay and patrol off the port side.

Future submarine location: about 200 m from the carrier toward the artillery island, approximately X = -200, Z = 0. There is no submarine objective yet. Keep any future special weapon trips rare.
