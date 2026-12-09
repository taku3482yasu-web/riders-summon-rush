# ライダーズサモンラッシュ フェーズ4 実装指示書（Claude Code 向け）

この指示書は、フェーズ3まで入っている `riders-summon-rush` リポジトリに、フェーズ4「中身を増やす」を実装するためのものです。
中身（名前・技・数値）は設計書「ライダー×怪人 3D対戦ゲーム 設計書」に合わせて、すでに `data/` の JSON に書いてあります。
**プログラムはこの指示書を読みながら書いてください。データの数値は JSON を正とし、コードに数字を直接書かないこと。**

---

## 0. 作業のルール

- コメント・画面の文字は日本語。ID は英小文字（`homura_kiwami` など）。名前を変えても ID は変えない
- 「ルールの計算（`src/core`）」と「画面（`src/render`）」を分けたままにする。新しい計算はなるべく `src/core/rules.js` か新しい `src/core/*.js` に書き、Three.js を使わない
- 新しいライダー・技・怪人は「JSON に足すだけでゲームに出る」ように作る。ライダーごとの `if (rider.id === 'homura')` は書かない（見た目の飾りだけは例外として `look` のフラグで分ける）
- ステップが1つ終わるたびに次の3つを確かめてからコミットする
  1. `node tools/check-data.mjs` が「問題なし」
  2. トレーニングとバトル（NPC）を開いてエラーが出ない
  3. 各ステップの「確認すること」を満たす
- オンライン（フェーズ3）を壊さない。ホストだけが計算し、参加者には状態とできごとを送る仕組みのまま足していく（「5. オンラインへの追加」）
- 重くなったら人数・一般人の数・敵の上限を下げてよい（設計書の決定事項）

## 1. フェーズ4の関門（ここまでできたら完成）

1. ライダー10体（全員5フォーム：基本・別フォーム2つ・強化・究極）と、怪人12系統（4種族×3つの型）で戦える
2. 3ステージ（市街地・採石場・森と遺跡）を選べて、それぞれのボスが試合中に現れる
3. ボスを倒すとスーパーアイテムが出て、ライダーは究極形態（90秒）、怪人は完全体（90秒）になれる
4. キャラクリ（生身の見た目）と、ライダー・怪人のカスタマイズ（配色・変身ポーズ・エフェクト・クレストの出方・待機音・変身音・決め台詞）が保存でき、試合と変身演出に反映される
5. 効果音とBGMが鳴る（音量は設定で変えられる）
6. ソロ（NPC）でもオンラインでも、上の全部が動く

ソロ限定モード（ボスラッシュ・怪人サバイバル・チャレンジ）はステップ4-11。時間や重さの都合で次のフェーズに回してもよい。

---

## 2. このキットの中身と置き方

| 場所 | 中身 | 置き方 |
| --- | --- | --- |
| `data/riders.json` | ライダー10体。全員に究極フォーム（tier: `ultimate`）を追加 | 上書き |
| `data/moves.json` | 技333個（ライダー・怪人・吸収技） | 上書き |
| `data/kaijin.json` | 怪人12系統 | 上書き |
| `data/items.json` | 武器12種・サポート9種・スーパーアイテム・補給投下・弾の箱 | 上書き |
| `data/enemies.json` | ゲートン・ゲートナイト＋ボス3体＋合体ボス（ボスラッシュ用） | 上書き |
| `data/stages.json` | 市街地（ギミック追記）・採石場・森と遺跡 | 上書き |
| `data/balance.json` | 究極・完全体・ボス・天気・種族の特性などを追加 | 上書き |
| `data/customize.json` | キャラクリのパーツ、変身ポーズ・エフェクト・音、怪人の模様、称号、解放条件 | 新規 |
| `data/challenges.json` | チャレンジのお題20個 | 新規 |
| `data/audio.json` | 音のIDとファイルの対応、ループの位置 | 新規 |
| `assets/audio/` | 効果音29・待機音5・変身音5・BGM6（すべて自作合成のMP3） | 新規 |
| `assets/textures/` | クレスト10枚、一人称の枠（ライダー10・種族4）、怪人の模様3枚 | 新規 |
| `tools/check-data.mjs` | データの書き間違いチェック（フェーズ4版） | 新規 |
| `tools/asset-src/` | 音と画像を作り直すためのPythonスクリプト（ゲームでは使わない） | 新規（任意） |
| `docs/` | この指示書と素材一覧 | 新規 |

`data/net.json` は変更なし（キットに入っていない）。

**データだけ先に上書きしても、フェーズ3のコードはそのまま動く**ことを確かめてあります（新しいライダーがNPCとして出てくる。新しい技の形はまだ何も起きない）。ただし「3. すぐ直すところ」の1番（究極カプセルが落ちる）だけは最初に直してください。

---

## 3. データが変わったことで、すぐ直すところ（ステップ4-1でやる）

| # | 変わったこと | 直す場所 |
| --- | --- | --- |
| 1 | フォームに tier `ultimate`（究極）が増えた。究極のカプセルは**作らない** | `src/game/items.js` の `randomItem`（`capsule_normal` は tier が `base` か `alt` のフォームだけ）、`src/game/citizens.js` の `rescue` も同じ。`items.spawn.capsuleTiers` に書いてある |
| 2 | 別フォームの `finisherBonus` が文字から `{ text, fx }` に変わった | 表示している所は `.text` を使う。`fx` は4-2で使う |
| 3 | ライダー10体・怪人12系統になった | `src/ui/lobby.js` の選択ボタンが多くなるので、ライダーは2段、怪人は「種族→型」の2段で選べるようにする |
| 4 | `stats` に `jump`（ジャンプ倍率）と `cooldown`（クールタイム倍率）が増えた（無いときは1） | `fighter.js` のジャンプとクールタイムの計算 |
| 5 | 武器に `kind: "throw"`（投げる）が増え、武器ごとに出るグレード `grades` がついた | `items.js`（4-8で本対応。それまでは throw を出さない） |
| 6 | `enemies.json` に `kind`（`mob` / `boss`）がついた | ゲートンなどを `kind: "mob"` で探すように |
| 7 | `customize.json`・`challenges.json`・`audio.json` が増えた | `src/core/data.js` の `FILES` に追加。`validate()` は `tools/check-data.mjs` と同じ内容に寄せる |
| 8 | HUDのフォーム名 | 究極は「焔極」のようにフォーム名だけ出す（「焔極フォーム」にしない） |

---

## 4. 作業の順番

### 4-1 データの読み込みと互換の修正

- 上の表の1〜8を直す
- ロビーで10体・12系統を選べるようにする（ボタンに色をつけ、クレスト画像 `customize.crests[riderId]` を小さく出すと分かりやすい）
- **確認すること**：新しいライダーでトレーニングに入れて、基本フォームに変身できる。カプセルに「〇〇極カプセル」が出てこない

### 4-2 技の形と状態異常を増やす（いちばん大事）

`src/game/combat.js` の `executeMove` と、`fighter.js` の `takeHit`・`update` を広げます。
いまある形：`arc / multi / dash / leap / blink / area / beam / projectile / buff / heal / deploy`

#### 新しい形（shape）

| shape | 動き | 使うパラメーター |
| --- | --- | --- |
| `jump` | 高く跳ぶ。`air: true` なら空中でも出せる（エアジャンプ）。`damage` があれば踏み切った場所に小さな範囲攻撃 | `boost`（ジャンプ力の倍率）, `air`, `damage`, `radius` |
| `dive` | 空中なら斜め下へ一直線に蹴り込み、着地で範囲攻撃。地上なら短い突進 | `distance`, `damage`, `radius` |
| `blink_behind` | `range` 以内で一番近い相手の背後へ瞬間移動。相手がいなければ前へ `distance` だけ瞬間移動 | `range`, `distance` |
| `blink_strike` | `blink_behind` のあと、その場で `radius` の範囲攻撃（朧のキック必殺技） | `range`, `radius`, `damage`, `clones`（見た目の分身の数） |
| `rewind` | `seconds` 秒前にいた場所へ戻る（`fighter` に位置の履歴を0.1秒ごとに3秒分ためておく） | `seconds` |

`blink` は `radius` があれば、移動先で範囲攻撃も出す（雷電極の専用技）。

#### 当たったときの効果（どの技にもつけられる）

| パラメーター | 効果 | 実装のめやす |
| --- | --- | --- |
| `stun` | しびれて動けない（秒） | いまある |
| `burn` | やけど・毒（秒）。0.5秒ごとに2.5ダメージ | いまある |
| `slow`, `slowTime` | 移動速度を `1 - slow` 倍にする（秒） | `buffs` に `mult.speed` で入れる。重ねたときは一番強いものだけ。下限は `balance.status.slowMin` |
| `freeze` | 凍って動けない（秒）。見た目は青白くする | `stun` と同じ扱い＋見た目。上限 `balance.status.freezeMax` |
| `knockup` | 打ち上げ（秒）。上に跳ね上げ、その間は動けない | `velY` を上げて `stun` |
| `knock` | 吹き飛ばし | いまある |
| `pull` | 攻撃した人（範囲技なら範囲の中心）の方へ引き寄せる（m） | 位置をずらす（壁の判定を通す） |
| `blind` | 目くらまし（秒）。プレイヤーは画面を白くし、NPCは狙いがずれる（`balance.status.blindAimError`） | 参加者には状態として送る |
| `drain` | 与えたダメージ×この割合だけ自分が回復 | `dealHit` で |
| `weaken` | `{ attack, time }` 相手の攻撃力を下げる | 相手の `buffs` に入れる |
| `healBlock` | 回復できない（秒） | `heal()` で止める |
| `invert` | 左右の操作が逆になる（秒） | プレイヤーの `ctrl` を逆にする。NPCは無視してよい |
| `cdUp` | 相手の技のクールタイムを増やす（秒） | `cd` に足す |
| `pierce` | 弾が当たっても消えずに貫く | 同じ相手には1回だけ当てる |
| `pierceWalls` | ビームが建物を貫く | 何もしない（いまのビームは貫いている）。逆にふつうのビームは建物で止めると良い |
| `homing` | 弾が相手を追いかける（1秒に曲がれる角度・ラジアン） | 近い相手へ向きを少しずつ変える |
| `split` | 当たると小さな弾に分かれる（数） | 九尾大狐火 |
| `echo` | 同じ攻撃が `echo` 秒後にもう一度出る | 時の刃 |
| `repeat` | `dash` を続けて何回出すか / `area` を何回くり返すか | 流星連突進・千年の地響き |
| `backward` | `dash` を後ろ向きに | 雪煙 |
| `advance` | `multi` の1発ごとに前へ進む距離 | 獅子王乱舞 |
| `freezeLast` | `multi` の最後の1発だけ凍らせる（秒） | 白狼乱爪 |
| `preStun` | 跳ぶ前に正面の相手をしびれさせる（秒） | 鷲翼・天翔烈脚 |
| `iceLine` | 着地点から前へ氷の柱を並べる `{count, gap, slow}` | 白狼鎧・氷河脚 |
| `rings` | 着地の衝撃波を何回広げるか | 鯨鳴・大共鳴脚 |
| `sweep` | ビームを左右に何度なぎ払うか | 大星雲砲 |
| `charge` | 押している間ためて、離すと撃つ（最大秒数）。威力は50%〜100% | チャージショット・ロングボウ |
| `grab` | 見た目だけ（つかんで投げる動き） | |
| `spin` / `clones` | 見た目だけ（回転・分身） | |
| `healSelf` | 技を出した人が回復 | 大合奏 |
| `buffSelf` | `{ attack, time }` 技を出した人を強化 | 大交響曲 |
| `guard` / `guardSelf` | 技を出している間（または出した後2秒）受けるダメージをこの倍率に | 盾突進・王墓の守り |
| `leaveZone` | 当たった場所に設置ゾーンを残す `{slip, slow, dps, life}` | 永久凍土・毒の頭 |
| `poisonCloud` | 当たった場所に毒の雲（半径） | 猛毒の牙 |
| `followUp` | 見た目（獅子が追い打ち） | |
| `ground` | ビームを地面を走る割れ目として描く | 霜巨人の大地割り |
| `allies` | 味方にもかける。**チーム戦がまだ無いので、今は自分だけ** | |

#### 自分にかける効果（`shape: "buff"` などで使う）

| キー | 効果 |
| --- | --- |
| `mult.attack / speed / defense` | いまある |
| `stealth` | 姿を消す。`balance.stealth.visibleDistance` より近い相手と自分にだけ薄く見える。`breakOnAttack` なら攻撃で解ける。数字なら秒数（`dash` などに付いているとき） |
| `glide` | 落ちるのがゆっくり（重力×`balance.ultimateTraits.glide.gravity`） |
| `hover` | 空中にとどまる（重力0。上下はしない）。数字なら秒数 |
| `flight` | 自由に飛べる。Space で上昇、Shift で下降、上限 `balance.ultimateTraits.flight.maxHeight` |
| `projectileBlock` | 飛んでくる弾を消す。数字なら秒数 |
| `projDefense` | 弾のダメージをこの倍率に |
| `superArmor` | ひるまない（`stun`・`knock`・`knockup` を受けない）。数字なら秒数 |
| `shieldHits` / `evadeHits` | 次の攻撃を何回まで無効にする（星屑の盾・残像） |
| `backstab` | 相手の背中側（向きの差が120度以上）から当てると×この倍率 |
| `nextHitMult` | 次の1発だけ×この倍率 |
| `berserk` | HPが減るほど攻撃が上がる（HP0に近いとこの倍率） |
| `atkSpeed` | 左クリックの間隔を短くする |
| `contactSlow` | 触れた（近接攻撃してきた）相手を遅くする |
| `taunt` | 近くのNPCがこの人を優先して狙う |
| `invulnerable` | ダメージを受けない。数字なら秒数 |
| `root` | その場から動けない（石化） |
| `reveal` | いまある（近くの相手がミニマップに出る） |
| `autoFire` | `{damage, interval, range}` 近くの相手を自動で撃つ（全砲門展開） |
| `heal` + `over` | `over` 秒かけて少しずつ回復（応援歌） |
| `push` | 前へ押し出す速さ（滑空） |

#### 設置（`shape: "deploy"`）

いまある：`turret / mine / minion`。増やすもの：

| deploy | 中身 |
| --- | --- |
| `wall` | 前に壁（幅 `width`、HP `wallHp`、`life` 秒）。弾を止め、人も通れない（当たり判定の箱として一時的に足す） |
| `clone` | 自分そっくりの分身。NPCが狙う。攻撃はしない |
| `smoke` | 煙。中は見えない（視線の判定 `lineBlocked` で煙を通さない）。中にいる人は表示しない |
| `zone` | 地面に効果のある円 `zone: {slow, slip, dps, grab}`。`slip` は滑る（動きに慣性） |
| `web` | 蜘蛛の巣。踏んだ相手を `stun` 秒止めて消える |
| `star` | 星。自分の星どうしを光の線で結び、線を横切った相手に0.5秒ごと `damage` |
| `timebomb` | `delay` 秒後に爆発（時計の針） |
| `tornado` | 前へ進む竜巻。当たった相手を `knockup` |
| `procession` | 前へ進む亡霊の列。当たった相手を `stun`（死者の行進） |

#### 別フォームの必殺技の追加効果（`finisherBonus.fx`）

設計書どおり、どれも「必殺技の強さ+15%分」。いまは威力×1.15 になっているので、**威力×1.15 はそのまま**にして、下の見た目と小さな効果を足します（強くしすぎない）。

| fx | 内容 |
| --- | --- |
| `followSlash` | 最後に二刀の追い斬りの見た目 |
| `explosion` | 当たった場所に炎の爆発の見た目 |
| `quick` | 必殺技の出が速い（演出を短く） |
| `lightning` | 当たった場所に落雷の見た目 |
| `cannon` | 最後に大砲の一発の見た目 |
| `mines` | 使った場所に地雷が3つ残る（威力は小さく10） |
| `iceShards` / `iceWall` | 氷の弾が飛び散る / 使った後に前へ氷の壁 |
| `windBlade` / `airBoost` | 範囲が1.2倍 / 空中から出すと威力×1.1（その代わり地上では×1.0） |
| `cloneEcho` / `backstab` | 分身が同じ技をまねる見た目 / 背後から当てると×1.2 |
| `healAlly` / `bigKnock` | 使うと自分が20回復 / 吹き飛ばし大 |
| `lowHpBoost` / `guard` | HPが少ないほど×最大1.2 / 使っている間ダメージ半分 |
| `preDash` / `leaveStars` | 出す前に前へ少し突進 / 使った場所に星が3つ残る |
| `hasteAfter` / `slowOnHit` | 使った後3秒速く / 当たった相手が3秒遅く |

- **確認すること**：トレーニングで氷狼・疾風・朧・奏鳴・轟牙・星雲・刻冥の固有技8つと必殺技3つが全部「何か起きる」。どれもエラーにならない

### 4-3 ライダー7体の見た目と一人称の枠

- `src/render/character.js` の `setLook` を広げる。`look` に `wings`（翼）、`cape`（マント）、`mane`（たてがみ）、`tails`（尻尾の数）、`halo`（後光）、`armor`（肩鎧）のフラグがある。簡単な形（円柱・円すい・平らな板）で作り、色は `look.color / accent`
- ヘルメットの形をライダーごとに少し変えるとシルエットで分かる（設計書「召喚獣はシルエットで誰か分かるように」）。`riders.json` の `id` で形を選ぶ表を `character.js` に1つ作る（ここだけはIDで分けてよい）
- 変身中に一人称にしたとき、`customize.hudFrames[riderId]` の画像を画面いっぱいに重ねる（`<img>` を HUD に置いて切り替えるだけでよい）。怪人は `customize.hudFrames[tribe]`
- **確認すること**：10体のシルエットが見分けられる。一人称で枠が出る

### 4-4 怪人12系統

- `kaijin.json` に12系統。`tribe`（east / west / north / south）× `role`（attack / tank / disrupt）
- 見た目：種族ごとに頭の飾りを変える（東＝角、西＝コウモリの耳か翼、北＝毛皮と氷のとげ、南＝羽根の冠）。型ごとに体形を変える（攻撃＝細め、耐久＝太く大きく、妨害＝小さく浮いている感じ）
- 種族の特性（`tribeTrait` と `balance.tribe`）
  - `nightFogStealth`（東）：天気が夜・霧のとき、他の人の画面とミニマップに出る距離を30%短く
  - `absorbHeal`（西）：取り込むたびに最大HPの10%回復（雷雨のときは15%）
  - `chill`（北）：攻撃が当たった相手を2秒間10%遅く（雪のときは15%）
  - `sunPower`（南）：天気が「昼・晴れ」か、砂地のエリア（`area.sand: true`）で攻撃力+10%
- 模様：`customize.kaijin.patterns` の画像を体のマテリアルにかける（白い部分だけ2色目にする）
- **確認すること**：12系統すべてで幼体→上位体まで進化でき、3つの固有技と必殺技が出る

### 4-5 スーパーアイテム・究極形態・完全体

- スーパーアイテム（`items.super`）はボスを倒したときだけ出る。**最後の一撃を入れた人に直接渡す**（設計書）。チーム戦は未実装なので考えなくてよい
- ライダー：どのライダーでも使える（色は関係ない）。カプセル枠に入る
  - 変身中に選んで R → 究極フォーム（tier `ultimate`）にフォームチェンジ。生身なら F でそのまま究極に変身
  - 変身のHPは `balance.ultimate.hp`（400）。90秒（`forms[].duration`）たつと強化フォーム（`revertTo`）に戻る。戻るとき変身のHPは比率を保つ
  - 究極の間は必殺技ゲージのたまる速さ×2（`gaugeRate`）、必殺技は `finisherChange` の究極版
  - `trait`（とくせい）：`glide`（焔極・滑空）、`flight`（雷電極・疾風極・飛行）、`slowAura`（氷狼極・周りが遅くなる）、`autoFire`（鉄騎極）、`stealthLong`（朧極・隠れる時間2倍）、`regen`（奏鳴極・1秒に3回復）、`superArmor`（轟牙極）、`maxRange`（星雲極・射程1.5倍）、`cooldownHalf`（刻冥極）。数値は `balance.ultimateTraits`
  - 演出：召喚獣の全身が現れて体に重なる（大きな半透明の形をクレストのように重ねるだけでよい）
- 怪人：G長押しで取り込むと完全体（4段階目）。HP550×型の倍率。90秒で上位体に戻る。必殺技は `perfect` 版、吸収技は×1.5（`perfectMult`）
- 生身・幼体・成体の怪人がスーパーアイテムを持っていても使えない（ライダーは変身中か生身、怪人は上位体のときだけ）。使えない人が倒されると落とす
- **確認すること**：トレーニングの H キーの横に「J：スーパーアイテムをもらう」を足して、10体全員の究極と、12系統の完全体が90秒で戻ることを確かめる

### 4-6 ボス3体（＋合体ボス）

新しいファイル `src/game/boss.js`。データは `enemies.json` の `kind: "boss"`。

- 出る時間：`balance.boss.times`（5分・10分）。2回目は `secondChance`（50%）で出ないこともある。**ステージの `boss` のボスだけが出る**
- 出る30秒前（`warn`）に空を赤く（`skyColor`）して、マップとミニマップに出る場所を出す。お知らせ「ボス〇〇が現れる！」と効果音 `boss_warn`
- HP：`hp + hpPerPlayer × (参加人数 − basePlayers)`。12人で3000（設計書）。少ない人数でも1000より下げない
- 怒り状態：HPが `rageAt`（半分）を切ると攻撃が増える（`rageOnly` の技が解禁）、動きが速くなる
- ボスは一番近いキャラクター（プレイヤー・NPC）をねらう。一般人は無視
- 弱点（`weakPoint`）
  - メガロゴーレム：背中のコア（高さ9m）。背中側から当てた攻撃と、高い所から当てた攻撃は×2。怒り状態でコアが光る。歩くと小さな建物を壊す（壊せる建物は `footprints` のうち高さ8m以下だけ、壊れたら当たり判定の箱を消す）
  - ガンクツオウ：地中を移動（その間は無敵）。地面が盛り上がる合図（1.2秒）のあと飛び出して攻撃。飛び出した直後2秒は×1.5。落石ギミックを当てると2秒ひるむ
  - コダイオロチ：頭3つ（それぞれHPあり）。頭を全部倒すと本体が8秒無防備（本体のHPはこの間だけ減る）。怒り状態で倒れた頭が1回だけ再生、尾のなぎ払い。封印装置で4秒止まる
- 倒したら：最後の一撃の人にスーパーアイテム、周りにエピックのアイテムを3つ
- NPC：「つよい」はボスもねらう（設計書）。「ふつう」はボスに近づかれたら戦う、「よわい」は逃げる
- 合体ボス（`gate_chimera`、名前は仮）はボスラッシュ専用。3体の技を使う
- 見た目：簡単な形を大きく組み合わせる（ゴーレム＝四角い岩の巨人、ガンクツオウ＝大きな爪のモグラ、オロチ＝長い首3本の大蛇）。3D生成AIのモデルは後で差し替え
- **確認すること**：3ステージそれぞれでボスが出て、倒すとスーパーアイテムがもらえる。NPCだけの試合でも止まらない

### 4-7 ステージ②③・ギミック・天気

#### ステージ

- `stages.json` に3つ。大きさは**3つとも 240m × 160m（市街地と同じ）**。設計書は約400m四方だが、ブラウザの重さを考えて今は同じにしてある（あとで広げてよい）
- `src/render/world.js` の `buildStage` に、エリアの `type` ごとの作り方を足す

| ステージ | type | 作り方のめやす |
| --- | --- | --- |
| 採石場 | `cliff_road` | 高さ10mの台地（`height`）。ふちに細い道。坂で登れるようにする |
| | `quarry_pit` | 中央の大穴（`depth: -8`）。地面を下げる代わりに、まわりを高い台地で囲んで穴に見せてもよい |
| | `cave` | 箱で作った屋根つきの通路（暗い。`dark: true` は中だけ明かりを弱く） |
| | `work_huts` | 小屋（入れる箱）が集まる。ゲートあり |
| | `gravel_hill` | 砂利山（高さ14m、段々に登れる）。`sand: true`（南の怪人が強い） |
| | `rail` | マップを横切る線路。ゲートあり |
| 森と遺跡 | `watchtower` | 高さ18mの塔（はしごの代わりに段々の足場）。ジャンプ台 |
| | `ruins` | 石の柱が並ぶ神殿。ボスが出る |
| | `waterfall` | 滝（板）と川（流れのゾーン）。ゲートは滝の裏 |
| | `deep_forest` | 木を密に置く（`treeDensity`）。木はまとめて描く（InstancedMesh）こと |
| | `underground` | 遺跡の下の暗い通路（実際には地上に屋根つきで作る） |
| | `poison_swamp` | 毒の沼（ゾーン）と浮き島の足場。ゲートあり |

- 地面の色・空の色は `stage.ground` / `stage.sky`
- ロビーとオンラインの部屋で「ステージ：市街地 / 採石場 / 森と遺跡 / ランダム」を選べるように。オンラインでは開始メッセージ（`start`）にステージIDを入れる

#### ギミック（`stage.gimmicks`）

すべてを一度に作らなくてよい。**優先度A**から作る。

| 優先度 | type | 内容 |
| --- | --- | --- |
| A | `explosive_drum` | 攻撃すると爆発（`damage`, `radius`）。周りのドラム缶も連鎖。市街地のドラム缶（フェーズ1で置いてある）もこれにする |
| A | `jump_pad` | 乗ると高く跳ぶ（`power`） |
| A | `poison_swamp` / `river_current` | ゾーン：毒（`dps`, `slow`）／流れで押される（`push`） |
| A | `seal_device` | G で起動。`radius` 内の怪人（プレイヤー・NPC・敵）を `time` 秒弱らせる。ボスなら `stopsBoss` 秒止める。`cooldown` 秒で再使用 |
| A | `item_box` | アイテムボックス（いまある）。エリアを指定して置く |
| B | `minecart` | 線路を走るトロッコ。G で乗ると高速移動、ぶつかった相手に `damage` |
| B | `bike` | 戦闘用バイク。G で乗り降り。速く走れて、ぶつかると吹き飛ばす。乗っている間は攻撃できない |
| B | `boulder` / `heavy_machine` | 押す（攻撃する）と転がる・進む。当たると `damage`。ボスに当てると `stunsBoss` 秒ひるむ |
| B | `falling_tree` / `hanging_girder` | 攻撃すると倒れる・落ちる。下にいる相手に `damage` |
| B | `shutter` | G で開け閉め（閉じると壁） |
| C | `collapsing_floor` / `collapsing_scaffold` / `breaking_ladder` | 一定の重さ（人数）や攻撃で崩れる |
| C | `wire` / `elevator` / `vine` | ビルの間・つるの移動、上下に動く床 |
| C | `secret_passage` / `stone_trap` / `slide_slope` / `floating_platform` | 隠し通路、踏むと石が落ちる罠、滑り落ちる坂、浮き島 |

#### 天気（`balance.weather`）

- 試合ごとに `weight` の割合でランダムに決める（オンラインはホストが決めて `start` で送る）
- 明るさ（`light`）・霧（`fog`）・空の色を変える。雪は足が滑る（`slip`）、雷雨は `lightning`（予告の輪→落雷）
- 種族の特性（4-4）とつなぐ
- 画面の左上に「天気：霧」のように出す

- **確認すること**：3ステージでNPCバトルが最後まで進む。重さ（FPS）が市街地と大きく変わらない

### 4-8 武器・サポートの追加

- 武器12種（`items.weapons`）。出るグレードは `grades`。エピックには属性（`items.elements`）を1つつける（炎＝やけど、雷＝ときどきしびれ、氷＝遅く）
  - `dual_blades`（双剣）：速い連撃
  - `longbow`（ロングボウ）：左クリックを押している間ためる（`charge` 秒で最大）。威力 `minDamage`〜`damage`
  - `bazooka`：爆発する弾、弾数3
  - 投げる武器（`kind: "throw"`）：`count` 個まとめて持てる消耗品。`grenade`（`fuse` 秒後に爆発）、`sticky_bomb`（相手や壁にくっつく）、`throwing_knife`（まっすぐ）、`flashbang`（`blindRadius` 内で光を見た相手を `blind`）
  - 射撃武器は `ammoRegen`（1秒に1発）で弾が戻る。弾の箱（`items.ammoBox`）で満タン
  - 散弾ブラスターは遠いほど威力が下がる（最大30）
- サポート9種：`smoke_bomb`（煙幕、4-2の smoke と同じ）、`gachinko_radar`（10秒、40m以内の相手をミニマップに）、`cooldown_can`（固有技・専用技のクールタイムを0に）、`revive_charm`（持っているだけで、生身で倒されたとき1回だけHP30で起き上がる）
- 補給投下（`items.supplyDrop`）：4分と8分に空から箱が落ちてくる（20秒前に予告）。エピックが3つ
- マップに出るものの割合は `items.spawn.table`、エリアごとの出やすさは `area.lootBias`
- **確認すること**：トレーニングの Y キーで全部が並び、全部使える

### 4-9 キャラクリと変身演出

新しい画面「キャラクリ」をロビーに追加（タイトル→メニューを作るなら、そこに置く）。中身は `customize.json`。

- 生身：体型・肌の色・顔・目・髪型・服（上下）・靴・アクセサリー、と色（`palette`）。3人まで保存。「おまかせ」ボタン。名前（10文字まで、対戦中は頭の上に出す）
- ライダー（ライダーごとに保存）：差し色2色（メインの色＝ドライバーの色は固定）、変身ポーズ5、エフェクト6、クレストの出方3、待機音5、変身音5、決め台詞（変身時・必殺技時、20文字まで）、固有技3つ・必殺技1つ（いまのロビーの機能をここへ移す）
- 怪人（系統ごとに保存）：体の色2色、模様4、目の色、進化の演出3、決め台詞、必殺技
- 保存の形（設計書「データの形」に合わせる。キーは `customize.saveKey`）

```json
{
  "version": 1,
  "characters": [{ "name": "タクミ", "body": "normal", "skin": "#ffd7b5", "face": "face_01", "eyes": "eyes_02", "eyesColor": "#212121",
                   "hair": "hair_03", "hairColor": "#333333", "top": "top_02", "topColor": "#1e88e5", "bottom": "bottom_01", "bottomColor": "#212121",
                   "shoes": "shoes_01", "shoesColor": "#ffffff", "accessory": "acc_01", "accessoryColor": "#e53935" }],
  "current": 0,
  "riderSettings": { "homura": { "accent": ["#FFD54F", "#212121"], "pose": "classic", "effect": "feathers", "crest": "front",
                                 "standbySound": "drum", "henshinSound": "henshin_2", "henshinLine": "燃え上がれ！", "finisherLine": "これで決める！",
                                 "skills": ["homura_kaenzan", "homura_bakuen_dash", "homura_ryurin"], "finisher": "homura_shoudo_kyaku" } },
  "kaijinSettings": { "east_attack": { "colors": ["#c62828", "#ffeb3b"], "pattern": "stripes", "eyeColor": "#ffeb3b", "evolveEffect": "coreBurst",
                                       "henshinLine": "", "finisherLine": "", "finisher": "oni_kishin_kanabou" } },
  "unlocks": [], "titles": [], "currentTitle": null,
  "settings": { "volume": { "bgm": 0.5, "se": 0.8, "voice": 0.8 }, "transformCamera": true, "sensitivity": 1.0, "invertY": false, "quality": "mid", "damageNumbers": true, "killFeed": true },
  "records": { "bossRushBest": null, "survivalBestWave": 0, "challengeStars": {} }
}
```

- セーブにはIDだけを入れる。データにないIDが入っていたら初期値に直す（いまの `lobby.js` と同じ考え方）。`version` が古ければ新しい形に直す
- 変身演出の流れ（設計書「変身演出の流れ」、全体2.5秒）
  1. カプセルを入れる → 待機音（`audio.standby[...]`、ループ）
  2. 選んだポーズを取り、変身時の決め台詞を頭の上に文字で出す
  3. レバーを押し込む → 変身音
  4. カプセルが展開、召喚獣の影が一瞬出る
  5. 選んだ出方でクレスト（`customize.crests[riderId]` の画像を板に貼る）が出る
  6. クレストが体に重なり、選んだエフェクト（光の輪・粒子・羽根・花びら・稲妻・煙）と一緒に鎧を装着
  7. マスクの目が光って完了
- 自分の画面では変身の間だけカメラが前に回り込む（設定で切れる）
- 強化フォームは装着武器が飛んできて合体、究極は召喚獣の全身が重なる
- 怪人の進化演出3種（コアが光って破裂・繭・闇に溶ける）
- 必殺技のとき、必殺技時の決め台詞を出す。掛け声は `customize.rider.voices`（今は仮の合成音）
- 解放条件（`unlock`）のあるものは、ソロ限定モードの記録で解放する。4-11を作るまでは全部使えるようにしておいてよい
- オンライン：自分のカスタマイズを部屋に入るとき（`profile`）に送り、`start` の `roster` に入れて全員に配る。見た目と演出は各自のパソコンで再現する（文字は20文字まで、色は `#rrggbb` だけ受け付ける）
- **確認すること**：作ったキャラと演出が保存され、ページを開き直しても残る。オンラインで相手の見た目と変身演出が自分の画面でも同じ

### 4-10 音

新しいファイル `src/audio/sound.js`（Web Audio API）。

- `audio.json` を読み、最初にクリックされたとき（ブラウザの自動再生の決まり）に `AudioContext` を作って全部読み込む
- `playSe(id, pos?)`：位置があれば、カメラからの距離で小さく（30mで聞こえなくなるくらい）。同じ音が同時に鳴りすぎないよう、同じIDは0.05秒以内に1回まで
- BGM：ロビー＝`lobby`、試合＝ステージのBGM、ボスが出ている間＝`boss`、結果＝`results`。切り替えは1秒のクロスフェード。ループは `audio.loops` の `loopStart` / `loopEnd` を使う（MP3の頭とおしりの無音でつなぎ目が切れないように）
- 待機音は変身の 1〜3 の間だけループ
- 音量は BGM・効果音・掛け声を別々に（設定画面）
- 鳴らす場所の例：攻撃が当たった（`hit_light` / `hit_heavy`）、斬る（`slash`）、撃つ（`shot`）、ビーム、爆発、拾う、救助、吸収、クレスト、進化、変身解除（`detransform`）、ゲージ満タン、必殺技、エリア縮小の予告、ボスの予告と出現（`boss_warn` / `boss_roar`）、ゲート破壊、UI、勝ち・負け、凍る、回復
- オンライン：ホストが「できごと」に `['se', id, x, z]` を足して送り、参加者はそれを鳴らす（効果を出す `fx` と一緒に送るとよい）
- **確認すること**：音が鳴り、設定で消せる。BGMのつなぎ目で途切れない

### 4-11 ソロ限定モード（できれば）

設計書「ソロ限定モード」タブ。ストーリーモードは作らない。

- **ボスラッシュ**：最初から変身した状態（ライダーは基本と別フォームのカプセル、怪人は成体）。メガロゴーレム→ガンクツオウ→コダイオロチ→合体ボス。ボスの間に休憩（回復アイテム2つと強化カプセル1つ）。難しさ「ふつう／むずかしい」。クリアタイムを記録
- **怪人サバイバル**：3ステージの中の1エリアだけ。波ごとに敵が増え、ゲートナイトも混ざる。10波ごとにボス。波の間にアイテムが落ちる。ライダーは生身から。生身で倒されたら終わり。到達した波を記録
- **チャレンジ**：`challenges.json` の20個。`setup`（始め方）、`goal`（クリア条件）、`timeLimit`、`stars`（星3つの条件）。クリア条件の `type`：`kill / evolve / perfect / destroy / rescue / damage / status / backstab / multiHit / route / absorb / ...`。`require` は追加条件（フォームチェンジ回数、キック必殺技だけ、変身しない、など）。判定に必要なできごと（撃破・ダメージ・状態異常など）を `match.js` から通知できるようにする
- 記録と解放（`customize.unlockRules`）は localStorage のセーブに入れる

---

## 5. オンライン（フェーズ3）への追加

フェーズ3の「ホストが計算して、参加者は表示だけ」の形は変えない。足すもの：

| 追加 | どこ |
| --- | --- |
| ステージID・天気・ボスの予定を `start` に入れる | `src/main.js` の `startOnlineHost` と `src/net/clientview.js` |
| ロスター（`roster`）に各自のカスタマイズ（見た目・演出・決め台詞） | `room.js` の `cleanProfile`（長さと色の形を必ずチェック）、`clientview.js` |
| 状態に「姿を消している」「凍っている」「目くらまし」「飛んでいる」などのフラグ | `protocol.js` の `packShared`（ビットにまとめる）。姿を消している相手は、近くにいない参加者には送らないか、見えないようにする |
| ボス（部位ごとのHP、地中にいるか、怒り状態） | `protocol.js` に `b` を足す。`ENEMY_CODE` にボスを足す |
| 新しい設置物（壁・煙・ゾーン・星・竜巻など） | `DEPLOY_CODE` に足す。壁は参加者の画面でも当たり判定はいらない（計算はホストだけ） |
| 効果音 `['se', ...]`、決め台詞 `['line', fighterIdx, text]`、変身演出 `['ts', fighterIdx, step]` | `hostnet.js` の `wrapEffects` と同じ考え方で |
| 天気の落雷・補給投下・ボスの予告 | できごととして送る |

通信量が増えすぎないように、一般人と敵は「ホストのプレイヤー全員から60m以内」だけ送る形にしてもよい。

---

## 6. 重さ対策

- 木・柱・岩など同じ形がたくさんあるものは `InstancedMesh` でまとめる
- 輪郭線（裏返したメッシュ）はキャラクターとボスだけ。建物は今の線（EdgesGeometry）のまま
- ボスの体はパーツを少なく。影は使わない
- 一般人は最大20人（`balance.citizensPerStage.browser`）、敵は最大30体（`balance.enemyCap`）
- 音は同時に16個まで
- 12人＋ボス＋天気（雷雨）で、ふつうのノートPCで30FPS以上を目安にする。重ければ画質設定「低」で輪郭線と霧を切る

---

## 7. テスト

- `node tools/check-data.mjs`：ID の書き間違い、ライダーに固有技8つ・必殺技3つ（近距離・遠距離・範囲で1つずつ、キックが1つ）があるか、5フォームの並び、強化と究極の必殺技の変化先、威力が設計書の基準（基本120/100/90、強化150/125/110、究極・完全体200/170/150）か、怪人12系統、ボス、ステージのゲート2か所、音と画像のファイルがあるか、などを確かめる
- 頭の中だけでなく、**試合を最後まで回すテスト**があると安心（フェーズ2・3で使った、Three.js を見た目なしの代わりにして Node で試合を回す方法）。NPC12人・3ステージで、ボスが出て、誰かが究極か完全体になり、最後の1人が決まることを確かめる
- オンラインは、同じブラウザで2つのタブを開いて部屋を作り・入る形で確かめる（本物の PeerJS につながる）

---

## 8. 設計書から仮に決めたこと（あとで変えてよい）

- ステージの大きさは240m×160m（設計書は約400m四方）
- 合体ボスの名前は「合体ボス（名前は仮）」、ID は `gate_chimera`
- 掛け声の音声は、文字の決め台詞＋仮の合成音（`voice_ha` / `voice_ou` / `voice_seiya`）。本物の声はあとで差し替え
- 一人称の枠・クレストの絵は図形で作った仮の絵。デザインが決まったら同じファイル名で差し替え
- 必殺技の威力は、設計書の「近距離120・遠距離100・範囲90（1人あたり）」に全員そろえた（連打する技は合計、追いかける弾や連射は全弾当たったときの合計）
- 味方にかける技（`allies`）は、チーム戦ができるまでは自分だけにかかる
- 別フォームの追加効果は「威力×1.15」を残して、見た目と小さな効果を足す形にした
- 新しいライダー7体の別フォームの能力は、設計書の「速さ寄り（HP×0.85・攻撃×0.9・速さ+1.0）」「力寄り（HP×1.15・攻撃×1.15・速さ−1.0）」を基準に、支援・設置などの特殊なフォームは少し変えてある（`riders.json` の `stats`）
- 究極フォームの能力は全員「HP×1.0（変身のHP400）・攻撃×1.25・速さ+0.5」

---

## 9. 参考：データの主な形

### riders.json（究極フォームの例）

```json
{ "id": "homura_kiwami", "name": "焔極", "tier": "ultimate", "weapon": "召喚獣の力",
  "look": { "color": "#fff3e0", "accent": "#ff1744", "armor": true, "wings": true },
  "stats": { "hp": 1.0, "attack": 1.25, "speed": 0.5 }, "special": "homura_kiwami_enyoku",
  "finisherChange": { "homura_ryugazan": "homura_kiwami_tenshouzan", "homura_karyu_shourai": "homura_kiwami_karyuou", "homura_shoudo_kyaku": "homura_kiwami_tenzuikyaku" },
  "duration": 90, "trait": "glide", "source": "super_item" }
```

### kaijin.json（1系統）

```json
{ "id": "west_tank", "name": "魔族・耐久型", "tribe": "west", "role": "tank", "color": "#546e7a", "accent": "#80cbc4",
  "stages": [ { "id": "west_tank_1", "name": "スライム", "step": 1, "hp": 180, "speed": 6.5, "scale": 0.9, "skill": "west_tank_punipuni" }, "…" ],
  "finishers": [ { "base": "west_tank_golem_press", "perfect": "west_tank_ooabare" }, "…" ],
  "roleStats": { "hp": 1.3, "attack": 0.9, "speed": -0.5 }, "tribeTrait": "absorbHeal", "hudFrame": "blood", "perfectDuration": 90 }
```

### enemies.json（ボス）

`attacks[]` の `shape` は技と同じ考え方（`area / arc / projectile / dash`）に、ボス専用の `burrow`（地中から突き上げ）と `multiArea`（たくさんの予告の輪）を足す。`rageOnly: true` は怒り状態だけ。

設計書：https://claude.ai/artifact/SjYYY8QxLzw6SG2LzgZxXn
