# Map-specific NPC behavior

Set `npcPackage` on a map definition to an object with any of the hooks below. Maps without a package keep the standard AI. The package is shared, so keep per-soldier state in `bot.mapState`. The bot resets it on each spawn.

| Hook | Return value |
| --- | --- |
| `reserveInfantry(bot, teamSlot, engine)` | Return true to keep this soldier on foot instead of volunteering for vehicles, artillery or drones. Team slots start at zero. |
| `updateInfantry(bot, dt, engine, teamSlot, reserved, enemyDistance)` | Return true after handling movement and updating the soldier once for this tick. Return false to let regular combat and movement continue. This hook can also react to nearby enemies for unreserved infantry. |
| `tankDriveVector(tank, terrain)` | Return a world-space displacement `{ x, z }` toward the next waypoint. The tank brakes within 12 metres. Return null for ordinary navigation. |
| `tankTargetScore(tank, enemy, range)` | Lower scores are preferred. The normal range and visibility checks still apply. The default score is distance in metres. |

Infantry orders and flag carrying take precedence over the infantry hook. Use positions from the bot's visible target or a remembered sighting when choosing a local combat action.

## Existing examples

Flanders Field opts into `trenchAssault` in `src/world/FlandersField.js`. Its lanes and firing lines use authored map coordinates. The package expects a scaled map with `trenchProfile(x,z)`, `inTrench(x,z)`, and opposing bases on the Z axis. A trench profile alone does not activate assaults.

Petra defines its own tank routing and target scoring in `src/world/Petra.js`. It leaves infantry combat to the existing cover and resupply logic.
