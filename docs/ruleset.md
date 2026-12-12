# HKOS_V1: Hong Kong Old Style ruleset used by Jade Room

`ruleset id: HKOS_V1` · `version: 1.0.0` · Status: **implemented**, except where a rule is marked
*Unsupported*. Section 14 maps every rule to its tests.

This document is the single source of truth for game behaviour. The engine lives in
`packages/rules-hkos` (tiles, hand analysis, scoring, payments) and `packages/game-engine`
(state machine). Configuration lives in `packages/rules-hkos/src/config.ts`. A rule or value
changes only through a new ruleset version.

## 0. Sources and how conflicts were resolved

There is no single official, publicly available HKOS rulebook. HKOS_V1 is built from these
secondary sources, read in December 2026:

| Key | Source | Used for |
| --- | --- | --- |
| **WIKI** | Wikipedia, *Hong Kong mahjong scoring rules* (oldid 1389108688), <https://en.wikipedia.org/wiki/Hong_Kong_mahjong_scoring_rules> | Faan table, limit hands, scoring formula, point conversion, payment options |
| **MJT** | Mahjong Time, *Hong Kong Mahjong Rules* parts 1–4 and *Hong Kong Mahjong Scoring*, <https://www.mahjongtime.com/hong-kong-mahjong-rules.html> | Tile set, wall, dead wall, dealing, flowers, claims, claim priority, dealer rotation, rounds |
| **DAN** | K. Shirriff, *Dan's Hong Kong MJ rules* (1998), <https://static.righto.com/mj_hk_rules.html> | Cross-check of faan values and doubling point structure |
| **SNL** | Sparrow's Nest HK League rules overview (PDF, search excerpt only) | Supports the 3-faan minimum and a 10-faan cap |

Known disagreements and the HKOS_V1 choice:

| Topic | Variants found | HKOS_V1 choice |
| --- | --- | --- |
| All One Suit | 7 (WIKI), 6 (MJT, DAN) | **7** (WIKI) |
| Small Dragons | 5 (WIKI), 4 (MJT, DAN) | **5** (WIKI) |
| Maximum faan | 13 absolute (WIKI); 10 (HK Mahjong Association, cited by WIKI; SNL) | **10** by default (configurable 8–13) |
| Thirteen Orphans | 13 (WIKI), 6 (DAN) | Limit of **13**, capped by the maximum |
| All Concealed Triplets | Limit hand (WIKI); ruled a regular hand by the HK Mahjong Council in 2010 (search excerpt) | **Limit hand, 10** (WIKI) |
| Dead wall | 14-tile kong box replenished from the live tail (MJT); no reserved tiles (common house rule) | **14-tile dead wall** (MJT), `deadWallSize` configurable |
| Several players win on one discard | Nearest to the discarder wins (MJT); multiple winners (house rule) | **One winner, nearest in turn order** (MJT) |
| Payment | Discarder pays all; discarder pays half (WIKI) | **Discarder pays all**; self-draw is paid by all three (WIKI) |
| Points per faan | Full doubling; "half-spicy" schedule (WIKI) | **Half-spicy** by default; full doubling is configurable |
| Bonus tiles and the minimum | Bonus-tile faan does not count toward the minimum (search excerpt) | **Excluded** (configurable) |

## 1. Tiles (R-TILE)

- **R-TILE-1:** 144 physical tiles:
  - Characters (萬), dots (筒) and bamboo (索), 1–9, four of each (108).
  - East, South, West and North winds, four of each (16).
  - Red (中), green (發) and white (白) dragons, four of each (12).
  - Flowers 1–4 (梅蘭菊竹) and seasons 1–4 (春夏秋冬), one of each (8). *(MJT)*
- **R-TILE-2:** Every physical tile has a unique id from 0 to 143. A tile is always in exactly one
  location: wall, a player's concealed hand, a meld, a bonus area, a discard pile, or "in flight"
  (the tile currently being claimed). The engine checks this conservation invariant after every
  transition.
- **R-TILE-3:** Flower n and season n belong to the seat wind with the same number (1 = East,
  2 = South, 3 = West, 4 = North). *(MJT)*

## 2. Seats, dealer, winds (R-SEAT)

- **R-SEAT-1:** Seats are numbered 0–3. Play passes from seat *s* to *s+1 mod 4*. That is
  counter-clockwise viewed from above, so the next player is the one on your right. *(MJT)*
- **R-SEAT-2, initial dealer:** the server picks the first dealer seat uniformly at random with a
  cryptographically secure RNG. This is the digital equivalent of the dice throws in MJT part 2.
  Players choose their own seats in the lobby, so there is no wind-tile seat draw.
- **R-SEAT-3, seat winds:** the dealer is East. Seat wind = (seat − dealer) mod 4, read as
  East, South, West, North.
- **R-SEAT-4, prevailing wind:** starts at East. It advances by one wind each time the
  dealership passes back to the match's initial dealer seat. *(MJT: four rounds, E/S/W/N)*

## 3. Wall and dealing (R-WALL, R-DEAL)

- **R-WALL-1:** At hand start, all 144 tiles are shuffled with a CSPRNG in production. Tests use a
  seeded deterministic shuffle. The shuffled sequence is the wall. The *head* is the next normal
  draw and the *tail* is the next replacement draw. The dice break point only affects where the
  client draws the wall; it does not change the shuffled order.
- **R-WALL-2, dead wall:** the last `deadWallSize` = 14 tiles at the tail form the dead wall
  (kong box). Replacement draws come from the tail. Normal draws cannot take dead-wall tiles: a
  normal draw is only possible while more than 14 tiles remain. This is the same as MJT's dead
  wall that is "replenished from the tail end of the live wall". *(MJT part 3)*
- **R-WALL-3, exhaustion:** if the player to move must make a normal draw and only 14 or fewer
  tiles remain, the hand ends as an exhaustive draw (流局).
- **R-WALL-4:** a replacement draw is possible while at least one wall tile remains. If it is
  impossible (wall empty), the hand ends as an exhaustive draw. This is rare but reachable by legal
  play: kongs are not capped at four per hand, and a replacement draw keeps drawing past bonus
  tiles. *(Corrected in Phase 03A.1: an earlier note here said it could not happen. The rule itself
  is unchanged; see the R-WALL-4 test.)*
- **R-DEAL-1:** The deal draws from the head: three rounds of 4 tiles per player, starting with the
  dealer, then 1 tile each, then 1 extra tile for the dealer. The dealer holds 14 tiles and the
  others 13. *(MJT part 3)*
- **R-DEAL-2, initial bonus replacement:** starting with the dealer and going in turn order, each
  player exposes every bonus tile in their hand and draws a replacement from the tail. This
  repeats until no player holds a bonus tile. The server does this automatically, because exposing
  bonus tiles is mandatory. *(MJT part 3)*

## 4. Turn structure (R-TURN)

- **R-TURN-1:** The dealer starts in *self-action* with 14 tiles and draws nothing.
- **R-TURN-2, normal draw:** every other turn starts with a normal draw from the head (subject to
  R-WALL-3). A drawn bonus tile is exposed automatically and replaced from the tail. This repeats
  as needed. *(MJT part 4)*
- **R-TURN-3, self-actions after a draw:** win by self-draw (if legal, §8), declare a concealed
  kong, declare an added kong, or discard. These are also available on the dealer's first turn.
- **R-TURN-4:** After claiming a chow or pong, the claimer must discard. No kong and no win is
  allowed in that action.
- **R-TURN-5:** After any kong, the declarer makes a replacement draw (R-WALL-4) and then has
  R-TURN-3 self-actions again. Several kongs in one turn are allowed.

## 5. Melds and claims (R-MELD, R-CLAIM)

- **R-MELD-CHOW:** a chow is three consecutive numbers in one suit. It can only be formed by
  claiming the discard of the player immediately before you in turn order, with two matching
  tiles from your concealed hand. A chow cannot be formed from the wall. *(MJT part 4)*
- **R-MELD-PONG:** a pong is three identical tiles. It can be claimed from any player's discard
  with two matching concealed tiles. A concealed triplet in hand is not a declared meld.
- **R-MELD-KONG-EXPOSED:** any player holding three matching concealed tiles may claim a fourth
  from any discard as an exposed kong.
- **R-MELD-KONG-CONCEALED:** on your own turn (R-TURN-3) you may declare four identical concealed
  tiles as a concealed kong. Other players see that a concealed kong exists but not which tile it
  is. The tile is revealed at hand settlement.
- **R-MELD-KONG-ADDED:** on your own turn (R-TURN-3) you may add a matching tile from your concealed
  hand to one of your exposed pongs. A discard can never be added to a pong. *(MJT part 4)*
- **R-CLAIM-1, eligibility:** after a discard, each other player is independently eligible for:
  - **win** (§8, at least the minimum faan, counting the discard as the winning tile);
  - **kong**;
  - **pong**;
  - **chow** (next player only).
  The server computes each player's options privately.
- **R-CLAIM-2, claim window:** eligible players have a server deadline (product setting, §13) to
  claim or pass. A missing response at the deadline counts as a pass. The claim is resolved once
  every eligible player has answered, or when the deadline passes. The order in which responses
  arrive never affects the result.
- **R-CLAIM-3, priority:** a win beats a pong or kong, which beats a chow. *(MJT part 4)* Only one
  player can ever claim a pong or kong on a given discard, because there are only four copies.
- **R-CLAIM-4, multiple win claims:** only one player wins. It is the claimant who comes first in
  turn order after the discarder. *(MJT: "the player who sits to the right of the thrower")*
- **R-CLAIM-5:** if every eligible player passes, play moves to the player after the discarder,
  who makes a normal draw.
- **R-CLAIM-6:** the last discard before exhaustion may be claimed normally.

## 6. Robbing a kong (R-ROB)

- **R-ROB-1:** when a player declares an added kong, every other player who could win with that
  tile gets a claim window (win or pass only). Robbing a kong is a winning condition worth faan
  (§10), so it helps reach the minimum.
- **R-ROB-2:** if the kong is robbed, the tile goes to the robber. The declarer's meld stays a
  pong, and the declarer pays as the discarder (§11).
- **R-ROB-3:** concealed kongs and exposed kongs claimed from a discard cannot be robbed. The
  Thirteen Orphans exception found in some variants is **not** part of HKOS_V1.

## 7. Winning hands (R-WIN)

- **R-WIN-1, standard hand:** four sets (chow, pong or kong, exposed or concealed) plus one pair.
  Kongs count as sets. With *k* kongs the hand holds 14 + *k* tiles.
- **R-WIN-2, Seven Pairs:** seven pairs of **different** tiles. The hand must be fully concealed.
- **R-WIN-3, Thirteen Orphans:** one each of the 1 and 9 of every suit, the four winds and the
  three dragons, plus a duplicate of any one of them. The hand must be fully concealed.
- **R-WIN-4:** structure is checked separately from faan. A structurally complete hand is a legal
  win only if its faan, *excluding bonus-tile faan*, reaches `minFaan` = 3 (configurable; WIKI,
  SNL). Limit hands always qualify.
- **R-WIN-5:** the engine evaluates every valid decomposition of the hand and scores the one with
  the highest total faan, compared after the cap and before bonus tiles. Ties are broken by the
  pattern list. The winner never chooses the decomposition.
- **R-WIN-6, by discard:** the discarded tile completes the hand (R-CLAIM).
- **R-WIN-7, by self-draw:** the tile just drawn (normal or replacement) completes the hand, or
  the dealer's dealt hand is already complete (Heavenly Hand).

## 8. Faan table (R-FAAN)

The faan formula follows WIKI:

- **Non-limit hand:** total = min(max, hand + honors + bonus tiles + winning conditions).
- **Limit hand:** total = min(max, limit value + winning conditions). Honor and bonus-tile faan do
  not apply. If several limit hands match, only the highest counts.

`max` = `maxFaan` = 10 by default.

### 8.1 Hand patterns

| ID | Name | Faan | Definition and overlap rules |
| --- | --- | --- | --- |
| P-COMMON | Common Hand 平糊 | 1 | All four sets are chows. The pair is unrestricted. |
| P-ALL-TRIPLETS | All in Triplets 對對糊 | 3 | All four sets are pongs or kongs. |
| P-MIXED-ONE-SUIT | Mixed One Suit 混一色 | 3 | One numbered suit plus at least one honor tile. |
| P-ALL-ONE-SUIT | All One Suit 清一色 | 7 | One numbered suit, no honors. Excludes P-MIXED-ONE-SUIT. |
| P-MIXED-ORPHANS | Mixed Orphans 花幺九 | 1 | Every tile is a 1, a 9 or an honor, with both terminals and honors present. Adds to P-ALL-TRIPLETS or P-SEVEN-PAIRS. |
| P-SMALL-DRAGONS | Small Dragons 小三元 | 5 | Two dragon pongs or kongs plus a pair of the third dragon. Includes those two dragons' H-DRAGON faan. |
| P-GREAT-DRAGONS | Great Dragons 大三元 | 8 | Pongs or kongs of all three dragons. Includes their H-DRAGON faan. |
| P-SMALL-WINDS | Small Winds 小四喜 | 6 | Three wind pongs or kongs plus a pair of the fourth wind. Includes P-MIXED-ONE-SUIT. Seat and prevailing wind faan and P-ALL-TRIPLETS still add. |
| P-SEVEN-PAIRS | Seven Pairs 七對子 | 4 | R-WIN-2. Adds to P-MIXED-ORPHANS, P-MIXED-ONE-SUIT and P-ALL-ONE-SUIT. |

### 8.2 Honor sets

| ID | Name | Faan | Definition |
| --- | --- | --- | --- |
| H-DRAGON | Dragon pong 三元牌 | 1 each | Pong or kong of a dragon, unless already included in P-SMALL-DRAGONS or P-GREAT-DRAGONS. |
| H-SEAT-WIND | Seat wind 門風 | 1 | Pong or kong of your own seat wind. |
| H-PREVAILING-WIND | Prevailing wind 圈風 | 1 | Pong or kong of the prevailing wind. Stacks with H-SEAT-WIND when the two winds are the same. |

### 8.3 Bonus tiles

These do not count toward `minFaan` (R-WIN-4) and do not apply to limit hands.

| ID | Name | Faan | Definition |
| --- | --- | --- | --- |
| B-NO-BONUS | No flowers 無花 | 1 | The winner exposed no bonus tile. |
| B-OWN-FLOWER | Own flower 正花 | 1 | The flower matching your seat wind (R-TILE-3). Replaced by B-ALL-FLOWERS. |
| B-OWN-SEASON | Own season 正季 | 1 | The season matching your seat wind. Replaced by B-ALL-SEASONS. |
| B-ALL-FLOWERS | All four flowers 一台花 | 2 | All four flowers. |
| B-ALL-SEASONS | All four seasons 一台季 | 2 | All four seasons. |

### 8.4 Winning conditions

| ID | Name | Faan | Definition |
| --- | --- | --- | --- |
| W-SELF-DRAW | Self-drawn 自摸 | 1 | Won on a tile you drew yourself. |
| W-CONCEALED | Fully concealed 門前清 | 1 | No melds claimed from discards (concealed kongs allowed). Not awarded with P-SEVEN-PAIRS or with the L-THIRTEEN-ORPHANS, L-ALL-CONCEALED-TRIPLETS or L-NINE-GATES limit hands. |
| W-ROB-KONG | Robbing a kong 搶槓 | 1 | R-ROB. |
| W-LAST-TILE | Last tile 海底撈月 | 1 | Self-drawn on the last normal draw before exhaustion. |
| W-KONG-REPLACEMENT | Win on kong 槓上開花 | 2 | Self-drawn on a kong replacement tile. Includes W-SELF-DRAW. |
| W-DOUBLE-KONG | Win on double kong 槓上槓 | 8 | Self-drawn on the replacement after two kongs in a row in the same turn. Includes W-SELF-DRAW and W-KONG-REPLACEMENT. |

### 8.5 Limit hands

The value is min(`maxFaan`, listed value), so with the default cap every limit hand scores 10.

| ID | Name | Value | Definition |
| --- | --- | --- | --- |
| L-THIRTEEN-ORPHANS | Thirteen Orphans 十三么 | 13 | R-WIN-3. |
| L-GREAT-WINDS | Great Winds 大四喜 | 13 | Pongs or kongs of all four winds. |
| L-ALL-KONGS | All Kongs 十八羅漢 | 13 | Four kongs. |
| L-HEAVENLY | Heavenly Hand 天糊 | 13 | The dealer wins on the dealt hand (after bonus replacement) before discarding. |
| L-EARTHLY | Earthly Hand 地糊 | 13 | A non-dealer wins on the dealer's first discard, before any claim has been made. |
| L-ALL-HONORS | All Honors 字一色 | 10 | Every tile is an honor. |
| L-ALL-CONCEALED-TRIPLETS | All Concealed Triplets 四暗刻 | 10 | Four concealed pongs or kongs. Won by self-draw, or by a discard that completes the **pair**. |
| L-ALL-TERMINALS | All Terminals 么九 | 10 | Every set and the pair are 1s or 9s, with no honors. |
| L-NINE-GATES | Nine Gates 九子連環 | 10 | Fully concealed hand of 1112345678999 in one suit plus any tile of that suit. |

## 9. Points (R-PTS)

**R-PTS-1:** Faan converts to base points B. The default is the "half-spicy" schedule (WIKI):

| Faan | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B (half-spicy) | 1 | 2 | 4 | 8 | 16 | 24 | 32 | 48 | 64 | 96 | 128 | 192 | 256 | 384 |
| B (full doubling) | 1 | 2 | 4 | 8 | 16 | 32 | 64 | 128 | 256 | 512 | 1024 | 2048 | 4096 | 8192 |

## 10. Payments (R-PAY)

- **R-PAY-1, win by discard:** the discarder pays the winner B. *(WIKI "discarder pays all")*
- **R-PAY-2, win by self-draw:** each of the other three players pays the winner B/2, so the
  winner receives 1.5 B. *(WIKI)* B/2 is always a whole number, because B ≥ 8 for any legal win.
- **R-PAY-3, robbing a kong:** the robbed kong declarer pays as the discarder.
- **R-PAY-4:** dealers get no bonus and no penalty. Points always sum to zero, because there is no
  external source or sink.
- **R-PAY-5, exhaustive draw:** no payments.

## 11. Dealer continuation and match (R-MATCH)

- **R-MATCH-1:** if the dealer wins, or the hand ends in an exhaustive draw, the dealer stays
  (連莊). *(MJT)*
- **R-MATCH-2:** otherwise the dealership passes to the next seat (dealer + 1).
- **R-MATCH-3:** when the dealership passes back to the match's initial dealer seat, the prevailing
  wind advances (R-SEAT-4).
- **R-MATCH-4:** the match ends when the dealership would pass back to the initial dealer after
  the last prevailing wind round. That is the North round by default (`rounds` = 4, configurable
  1–4). Final ranking is by points, with ties broken by seat order from the initial dealer.
- **R-MATCH-5:** players start at 0 points, and negative scores are allowed. There is no
  bankruptcy rule. *(Product setting, no real money.)*

## 12. Not supported in HKOS_V1 (explicit exclusions)

- Penalties for a false win (詐糊) are not modelled: the server rejects any illegal win
  declaration, so a false win cannot happen.
- The "responsibility" (包) rules are not supported: Nine Pieces 九張包, Twelve Pieces 十二張包 and
  Fifth Tile 五子包生.
- Not supported:
  - Win on the last discard 河底撈魚 as a scoring pattern (the win itself is allowed).
  - An automatic win for holding seven or eight bonus tiles.
  - Kong payments.
  - Multiple winners on one discard.
- The discarder-pays-half payment variant is not supported. Full doubling is supported only as
  a configuration option.

## 13. Product settings (not mahjong rules)

These are configurable per room and stored with the match. Defaults:

| Setting | Default | Meaning |
| --- | --- | --- |
| `claimTimeoutMs` | 15000 | Claim window deadline. A missing response counts as a pass. |
| `turnTimeoutMs` | 30000 | Self-action deadline. On timeout the server discards the most recently drawn tile (otherwise the last tile in sorted hand order). It never declares a win or a kong for the player. |
| `disconnectGraceMs` | 60000 | A disconnected seat keeps its timers. If the seat is still disconnected after the grace period, every later deadline uses a 2000 ms timeout and the same fixed timeout policy. This is not a bot: it never claims, wins or chooses strategically. |
| `rounds` | 4 | Number of prevailing-wind rounds (R-MATCH-4). |

## 14. Worked scoring examples

These examples are executable tests (`packages/rules-hkos/test/examples.test.ts`). Notation:
m = characters, p = dots, s = bamboo, E/S/W/N = winds, Rd/Gd/Wd = dragons. The prevailing wind is
East and the winner sits South unless stated otherwise.

1. **Mixed one suit with a red dragon, won by discard.** The hand is 123m 456m, an exposed pong of
   777m, an exposed pong of Rd, and an EE pair; no bonus tiles.
   - P-MIXED-ONE-SUIT 3 + H-DRAGON 1 = 4 faan toward the minimum (4 ≥ 3, so legal), plus
     B-NO-BONUS 1, for a total of **5 faan**.
   - B = 24, paid by the discarder.
2. **All one suit, concealed, self-drawn.** The hand is 111p 234p 567p 888p 99p. The winner holds
   one flower that is not their own.
   - P-ALL-ONE-SUIT 7 + W-SELF-DRAW 1 + W-CONCEALED 1 = **9 faan**.
   - B = 96, so each opponent pays 48 and the winner gains 144.
3. **Thirteen Orphans by discard:** limit value 13, capped to **10 faan**. B = 128, paid by the
   discarder.
4. **Below the minimum, rejected.** A common hand with one exposed chow, won by discard, no bonus
   tiles. P-COMMON 1 counts toward the minimum (B-NO-BONUS does not), and 1 < 3, so this is **not
   a legal win**: the win option is never offered.
5. **Small dragons, self-drawn, concealed.** The hand is RdRdRd GdGdGd WdWd 234s 567s; no bonus
   tiles.
   - P-SMALL-DRAGONS 5 + P-MIXED-ONE-SUIT 3 + W-SELF-DRAW 1 + W-CONCEALED 1 + B-NO-BONUS 1 =
     11, capped to **10 faan**.
   - B = 128, so each opponent pays 64.

## 15. Rule-to-test compliance matrix

See `docs/testing.md`, section *Rules compliance matrix*. A rule counts as implemented only when it
has at least one passing automated test listed there.
