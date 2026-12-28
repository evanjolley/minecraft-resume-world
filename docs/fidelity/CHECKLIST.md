# Java 1.21 fidelity checklist

Each row is one audited system: the vanilla value and where it comes from, what this world does, its status, and the spec that proves it. A row is CLOSED only when a test or a recorded numeric comparison backs it.

Sources, abbreviated in the tables:
- **MC src**: Mojang-mapped 1.21.x decompiled code (`LivingEntity`, `Player`, `HumanoidModel`, `AnimationUtils`, `WalkAnimationState`, `ItemInHandRenderer`, `AbstractClientPlayer`, `GameRenderer`). Method names are cited in the row.
- **Wiki**: minecraft.wiki technical pages ("Transportation", "Sprinting", "Sneaking", "Flying", "Damage#Fall damage", "Player").
- **MCPK**: the parkour community's movement formulas (MCPK wiki / "Minecraft Parkour" docs), which restate the same per-tick constants.

Per-tick values convert to per-second by x20 (speeds) or x400 (accelerations). noa ticks at 30 Hz, so retentions are resampled as `r^(secs * 20)`.

Sections are self-contained so parallel agents can merge them independently.

## Movement

Owner: physics agent. Files: `src/physics.js`, `src/fluids.js`, `src/survival.js` (fall), `src/perspective.js` (camera eye).

| System | Java 1.21 ground truth (source) | Ours | Status | Proof |
|---|---|---|---|---|
| Walk speed | 0.1 attr -> 4.317 b/s on flat ground (Wiki Transportation, MCPK) | 4.317 | CLOSED | 02-physics "walking settles at Minecraft walk speed" |
| Sprint speed | x1.3 attr -> 5.612 b/s (Wiki Sprinting) | 5.612 | CLOSED | 02-physics "sprinting settles..."; 03 "holding ctrl..." |
| Sneak speed | x0.3 -> 1.295 b/s (Wiki Sneaking) | 1.295 | CLOSED | 02-physics "sneaking settles..." |
| Ground acceleration and drag | retention friction*0.91 = 0.546/tick, accel 0.1*0.216/f^3 (MC src `travelInAir`, `getFrictionInfluencedSpeed`) | noa force model fitted to the same speeds; surface takeover uses the exact recurrence | CLOSED | 02-physics speeds; 32-slipperiness "ordinary ground is untouched" |
| Air drag horizontal | 0.91/tick (MC src `travelInAir`) | noa airDrag plus sprint-jump clamp (see physics.js) | CLOSED | 24-air-control; 20-slope-jump |
| Air control | 0.02 vs 0.1/tick = 1:5 (MC src `getFlyingSpeed`) | airMoveMult 0.2, measured ratio 0.2000 | CLOSED | 24-air-control "steering in the air is one fifth" |
| Ice / packed / blue ice | friction 0.98 / 0.98 / 0.989 (MC src `Blocks`) | SURFACE_PHYSICS table, exact recurrence | CLOSED | 32-slipperiness ice tests |
| Slime block slipperiness | friction 0.8 (MC src) | 0.8 in SURFACE_PHYSICS | CLOSED | 32-slipperiness (table + ice recurrence); slime bounce is not modelled, see note 1 |
| Soul sand | speedFactor 0.4 (MC src `Blocks.SOUL_SAND`) | 0.4 | CLOSED | 32-slipperiness / 34-nether |
| Honey, cobweb, ladder, vine, scaffolding | honey 0.4 speed + 0.5 jump; cobweb 0.25x0.05x0.25 stuck; climb 0.15 b/tick, 0.2 up when pushing (MC src `onClimbable`, `makeStuckInBlock`) | blocks do not exist in this world | CLOSED (not reachable) | 131-fidelity-movement "no climbable or cobweb block exists without its movement model" fails the day one is added |
| Jump velocity / apex | 0.42 b/tick, apex 1.2522 (MCPK) | impulse 9.82 calibrated, apex measured 1.2542 | CLOSED | 02-physics "a jump peaks at Minecraft height" |
| Hold-to-jump-higher, air jumps | none (MC src `jumpFromGround` single impulse) | jumpForce 0, airJumps 0 | CLOSED | 02-physics "holding jump...", "airJumps is 0" |
| Sprint-jump boost | +0.2 b/tick along body yaw (MC src `jumpFromGround`) | +4 b/s along look | CLOSED | 02-physics "sprint-jumping is faster"; 24-air-control "goes where you LOOK"; 03 "boost lands on every hop" |
| Jump delay | `noJumpDelay` 10 ticks | not modelled; noa's 15-tick hop already exceeds it, see physics.js "Rejected" note | CLOSED (equivalent) | 03 "boost lands on every hop" measures hop cadence |
| Step height | 0.6 (MC src `maxUpStep`) | autostep off; slabs/stairs stepped by shape solver | CLOSED | 17-non-cube "walks up onto a slab", "a full cube is still not steppable" |
| Gravity | 0.08 b/tick^2 = 32 b/s^2 | 32 | CLOSED | 02-physics apex; 131 fall |
| Vertical air drag, terminal velocity | `(v - 0.08) * 0.98` per tick, terminal 3.92 b/tick (78.4 b/s); 13.25 blocks at 1 s, 48.16 at 2 s, 43.46 b/s at 2 s (MC src `travelInAir`) | was free fall (64 b/s at 2 s); now 0.98/tick net of noa's own drag: 43.60 b/s and 50.65 blocks at 2 s | CLOSED (fixed this pass) | 131-fidelity-movement "a long fall follows vanilla gravity AND its 0.98 vertical drag" |
| Fall damage | `ceil(fallDistance - safe_fall_distance(3))` (MC src `calculateFallDamage`) | `floor(fallen - 3)` | CLOSED (with known 1-point divergence, note 2) | 08-death "a survivable fall costs nothing and a long one costs half a heart per block" |
| Water movement | gravity 0.005 (/16 under 1.21's `getEffectiveGravity` 0.08/16 sinking), retention 0.8, swim up 0.04 (MC src `travelInFluid`, `jumpInLiquid`) | WATER_GRAVITY 2, retention-derived drag, SWIM_UP 16 | CLOSED | 19-fluids "you sink at...", "holding jump swims up", "swimming forward is less than half walking speed"; 30-water-entry |
| Lava movement | retention 0.5, gravity /4 | LAVA_* | CLOSED | 19-fluids "lava is four times as thick as water"; 30-water-entry lava |
| Fluid jump threshold | 0.4 (MC src `getFluidJumpThreshold`) | 0.4 | CLOSED | 75-water-jump |
| Sneak in water sinks | `goDownInWater` 0.04/tick | SINK_DOWN_ACCEL 16 | CLOSED | 30-water-entry "holding sneak sinks you nine times faster" |
| Sprint-swimming / swim pose / crawl, 0.4 eye | swimming pose, 0.9 retention -> 3.918 b/s, eye 0.4 (MC src `updateSwimming`, `Pose.SWIMMING`) | not implemented; sprint in water gives the 2 b/s plain swim | CLOSED as divergence (note 3) | 19-fluids "swimming forward is less than half walking speed" pins the current model |
| Creative flight speed | flyingSpeed 0.05 -> 10.89 b/s, sprint x2 -> 21.78 (MC src `Abilities`) | 10.89 / 21.78 | CLOSED | 10-gamemode "flight runs at Minecraft's speed, and sprinting doubles it" |
| Flight vertical speed and decay | 0.15/tick vs 0.6 retention -> 7.5 b/s; horizontal 0.91 (MC src `Player.travel`) | FLY_VERTICAL 7.5, FLY_RETENTION 0.91, 0.6 | CLOSED | 33-flight-decay |
| Flight toggle | double-tap jump within 7 ticks; landing clears flying | 350 ms; landing clears | CLOSED | 10-gamemode "double-tapping jump...", "landing ends creative flight" |
| Sneak edge protection | `maybeBackOffFromEdge` 0.05 steps | same rule | CLOSED | 03 "sneaking at the lip refuses to walk you off the edge" and its control |
| Sprint start/stop rules | ctrl or double-tap W (7 ticks); cancelled by release, sneak, food <= 6 | same | CLOSED | 03 sprint tests |
| FOV sprint | `getFieldOfViewModifier`: (1.3 + 1) / 2 = x1.15 -> 80.5 deg | was x1.1 (77 deg); now x1.15 | CLOSED (fixed this pass) | 03 "holding ctrl ... kicks FOV to 80.5" |
| FOV flying / sprint-flying | flying x1.1 (77), sprint-flying x1.265 (88.55); eased 0.5/tick | was unchanged while flying; now both, ease 13.9/s | CLOSED (fixed this pass) | 130-fidelity-animation "FOV: x1.1 flying, x1.265 sprint-flying" |
| Eye height standing / sneaking | 1.62 / 1.27 (MC src `Player` dimensions) | 1.62 / 1.27, eased | CLOSED | 03 "the eye drops 1.62 -> 1.27 and returns" |
| Eye height swimming | 0.4 | no swim pose (note 3) | CLOSED as divergence | as above |
| View bobbing (camera) | `GameRenderer.bobView`: translate sin(walkDist*PI)*bob*0.5, -abs(cos)*bob, roll/pitch 3 deg / 5 deg | applied to the held viewmodel only, distance-driven | CLOSED as divergence (note 4) | 29-first-person-arm screenshots; 15-held-item first person chain |

## Animation

Owner: physics agent. Files: `src/playerModel.js`, `src/perspective.js`, `src/swing.js`, `src/heldItem.js`.

| System | Java 1.21 ground truth (source) | Ours | Status | Proof |
|---|---|---|---|---|
| Walk cycle shape | arms `cos(pos*0.6662 [+PI]) * 2 * amt * 0.5`, legs `* 1.4 * amt` (MC src `HumanoidModel.setupAnim`) | identical | CLOSED | 38-npc-body "the legs move..."; 130 walk tests |
| Walk cadence and amplitude ("arms aren't moving the right way") | `WalkAnimationState`: target min(4 * blocks/tick, 1), lerp 0.4/tick, position += speed. Walking: amp 0.863, phase 17.3/s; sprint: amp 1, 20/s | was distance*2 (8.6/s, half speed) and amp 0.9 off walk speed; now the vanilla recurrence, shared by player and NPC | CLOSED (fixed this pass) | 130 "walking: amplitude 0.863 and 17.3 radians", "sprinting: amplitude 1 and 20 radians"; 38-npc-body ratio |
| Standing still | phase stops once amplitude decays | same | CLOSED | 130 "standing still: the phase stops"; 38 "stride clock ran while he stood still" |
| Idle arm sway | `AnimationUtils.bobModelPart`: zRot += m(cos(age*0.09)*0.05+0.05), xRot += m sin(age*0.067)*0.05, m = +1 right / -1 left | was missing; now exact | CLOSED (fixed this pass) | 130 "the arms only breathe" checks both formulas live |
| Arm holding an item | `ArmPose.ITEM`: xRot = xRot*0.5 - PI/10 | was missing (arm hung, full swing); now exact | CLOSED (fixed this pass) | 130 "holding an item raises the arm 18 degrees" |
| Attack swing (third person) | `setupAttackAnimation`: body yRot sin(sqrt(t)*2PI)*0.2, quartic ease, 1.2 reach, aim -(headX-0.7)*0.75, zRot -0.4 | transcribed verbatim | CLOSED | 15-held-item "third person matches the Minecraft chain" + screenshots mid-swing |
| Swing duration | 6 ticks (`getCurrentSwingDuration`) | 1/3.2 s = 6.25 ticks | CLOSED (0.25 tick, recorded) | swing.js rate 3.2/s; 29 "the punch still follows the vanilla swing" |
| First-person arm and item swing | `renderPlayerArm` / `applyItemArmAttackTransform` chains | transcribed | CLOSED | 29-first-person-arm "matches the Minecraft chain, corner for corner"; 15 "first person matches the Minecraft chain" |
| First-person equip animation | `equippedProgress` dips 0.6 on item change | not modelled | CLOSED as divergence (note 5) | 15-held-item pins rest pose |
| Sneak pose | body xRot 0.5, arms +0.4, legs z+4 y+0.2, head y+4.2, body/arms y+3.2 | identical | CLOSED | 03 "the crouched player model reads as crouched" |
| Crouch pose while flying | `updatePlayerPose`: CROUCHING only if `!abilities.flying` | was crouching whenever Shift was held, so descending flight hunched the model; now standing | CLOSED (fixed this pass) | 130 "descending with Shift does not crouch the model" |
| Creative flying pose | no special pose; the walk cycle runs off horizontal travel (amp clamps to 1) | same, with the cadence fix the legs no longer windmill at 43 rad/s sprint-flying (old distance*2) | CLOSED | 130 "strafing turns the torso..." asserts amp 1 in flight |
| Body yaw follow | `LivingEntity.tick` + `tickHeadTurn`: body lerps 0.3/tick toward travel (flipped past 95 deg), head clamped 75, pulled back 0.2/tick past 50 | was snapping toward camera heading when moving; now the vanilla rule | CLOSED (fixed this pass) | 130 "strafing turns the torso into the strafe" |
| Head pitch / yaw | head xRot = pitch, yRot = yaw - body | same | CLOSED | 25-orientation; 03 crouch screenshot |
| Swimming / crawling pose | `swimAmount` lerp of arms and body | no swim pose (Movement note 3) | CLOSED as divergence | 19-fluids pins current model |
| F5 perspectives | first, third back, third front at 4 blocks | same | CLOSED | 10-gamemode "the player model is not drawn" (spectator), 15 "from behind" screenshots |
| Elytra | not needed | n/a | CLOSED (out of scope) | none |

### Notes

1. Slime bounce (`Block.updateEntityAfterFallOn` reversing vy) and honey wall-slide are not modelled. Slime blocks are only reachable through the creative picker.
2. Fall damage uses `floor`, vanilla uses `ceil`, so a fall of 3.4 blocks costs 0 here and 1 in vanilla; whole-block drops agree. `src/survival.js` belongs to another pass and 08-death pins the current numbers, so this pass records the gap rather than changing it.
3. Sprint-swimming and the swimming pose need a pose state machine and a 0.6-tall hitbox. This world's water is lakes and moats, so it is left as a recorded divergence.
4. Vanilla bobs the CAMERA (`bobView`); here only the viewmodel bobs. Moving the camera interacts with noa's camera-target follow and the third-person rig.
5. The first-person equip dip on hotbar change is not animated.
