from __future__ import annotations

import html
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TMP_DIR = ROOT / "tmp" / "pdfs"
OUTPUT_DIR = ROOT / "output" / "pdf"
HTML_PATH = TMP_DIR / "sentio_prolog_workbook_mm.html"
RAW_PDF_PATH = TMP_DIR / "sentio_prolog_workbook_mm_raw.pdf"
FINAL_PDF_PATH = OUTPUT_DIR / "SENTIO_Chess_Prolog_Latwet_Laykyintkhan_MM.pdf"


def esc(value: str) -> str:
    return html.escape(value, quote=False)


def lines(items: list[str]) -> str:
    return "".join(f"<li>{item}</li>" for item in items)


def code_block(value: str) -> str:
    return f"<pre><code>{esc(value.strip())}</code></pre>"


def exercise(
    number: int,
    part: str,
    title: str,
    goal: str,
    concept: str,
    given: str,
    tasks: list[str],
    solution: str,
    explanation: list[str],
    query: str,
    note: str | None = None,
) -> str:
    note_html = f'<div class="note"><b>သတိပြုရန်</b><br>{note}</div>' if note else ""
    return f"""
    <section class="exercise">
      <div class="eyebrow">{part} · လေ့ကျင့်ခန်း {number:02d}</div>
      <h2>{title}</h2>
      <div class="goal"><b>သင်ယူရမည့် ရည်ရွယ်ချက်</b><br>{goal}</div>
      <h3>အခြေခံသဘောတရား</h3>
      <p>{concept}</p>
      <h3>ပေးထားချက်</h3>
      <div class="given">{given}</div>
      <h3>လုပ်ဆောင်ရန်</h3>
      <ol>{lines(tasks)}</ol>
      <div class="solution">
        <div class="solution-label">အဖြေ</div>
        {code_block(solution)}
        <h3>အဆင့်လိုက်ရှင်းလင်းချက်</h3>
        <ol>{lines(explanation)}</ol>
      </div>
      <h3>စမ်းသပ်မေးမြန်းချက်</h3>
      {code_block(query)}
      {note_html}
    </section>
    """


EXERCISES = [
    exercise(
        1,
        "အပိုင်း ၁ - အခြေခံဒေတာနှင့် တန်ဖိုးတိုက်ဆိုင်ချိတ်ဆက်ခြင်း",
        "စိတ်ခံစားမှုအလိုက် အင်ဂျင်ပရိုဖိုင်ကို မေးမြန်းခြင်း",
        "`profile/4` fact တစ်ခုနှင့် query တစ်ခုကို တိုက်ဆိုင်ချိတ်ဆက်ပြီး variable များ တန်ဖိုးရပုံကို နားလည်ရန်။",
        "Prolog တွင် အက္ခရာအကြီးဖြင့် စသော အမည်သည် variable ဖြစ်သည်။ Query တစ်ခုကို database ထဲရှိ fact များနှင့် အပေါ်မှအောက်သို့ တိုက်ဆိုင်စစ်ဆေးပြီး ကိုက်ညီသည့် argument တန်ဖိုးများကို variable များသို့ ချိတ်ဆက်ပေးသည်။",
        code_block("""
profile(stressed,    1,  1, 1320).
profile(frustrated,  2,  3, 1320).
profile(calm,        4,  6, 1600).
profile(neutral,     6, 10, 2000).
profile(focused,     8, 15, 2600).
profile(confident,  10, 20, 3190).
        """),
        [
            "`confident` စိတ်ခံစားမှုအတွက် depth, skill နှင့် ELO ကို ရယူမည့် query တစ်ကြောင်းရေးပါ။",
            "Variable တစ်ခုချင်းစီ ရရှိမည့်တန်ဖိုးကို ဖော်ပြပါ။",
        ],
        """
?- profile(confident, Depth, Skill, Elo).

Depth = 10,
Skill = 20,
Elo = 3190.
        """,
        [
            "`profile/4` ဟူသော functor နှင့် argument အရေအတွက် တူမတူ စစ်ဆေးသည်။",
            "ပထမ argument `confident` နှင့် မတူသော fact များကို ကျော်သွားသည်။",
            "`profile(confident, 10, 20, 3190)` ကိုတွေ့သောအခါ `Depth = 10`, `Skill = 20`, `Elo = 3190` ဟု တန်ဖိုးချိတ်ဆက်သည်။",
        ],
        "?- profile(confident, Depth, Skill, Elo).",
    ),
    exercise(
        2,
        "အပိုင်း ၁ - အခြေခံဒေတာနှင့် တန်ဖိုးတိုက်ဆိုင်ချိတ်ဆက်ခြင်း",
        "အခမဲ့စားယူနိုင်သော ရန်သူ့အရုပ်ကို ရှာဖွေခြင်း",
        "AND သဘောတရား၊ မအောင်မြင်မှုအပေါ် အခြေခံသော အငြင်း (`\\+`) နှင့် dynamic board facts များကို ပေါင်းစပ်ရေးသားရန်။",
        "Rule တစ်ခု၏ body ထဲရှိ ကော်မာသည် အခြေအနေအားလုံး အောင်မြင်ရမည်ဟု ဆိုလိုသည်။ `\\+ Goal` သည် `Goal` ကို သက်သေပြနိုင်ခြင်းမရှိမှသာ အောင်မြင်သည်။",
        code_block("""
turn(Color).
other(white, black).
other(black, white).
piece(Square, Color, Type).
attacked_by(Square, Color).
defended_by(Square, Color).
        """),
        [
            "ရန်သူ့အရုပ်ဖြစ်ရမည်၊ king မဖြစ်ရ၊ မိမိဘက်က တိုက်ခိုက်ထားရမည်၊ ရန်သူဘက်က ကာကွယ်မထားရဟူသော အခြေအနေများဖြင့် `free_capture/2` ကိုရေးပါ။",
            "Rule body ကို ဘယ်မှညာသို့ အဘယ်ကြောင့် ထိုအစီအစဉ်ဖြင့်ထားသည်ကို ရှင်းပြပါ။",
        ],
        """
free_capture(Square, TheirType) :-
    turn(Me),
    other(Me, Them),
    piece(Square, Them, TheirType),
    TheirType \\= king,
    attacked_by(Square, Me),
    \\+ defended_by(Square, Them).
        """,
        [
            "`turn(Me)` နှင့် `other(Me, Them)` က မိမိနှင့် ရန်သူအရောင်ကို တိတိကျကျ သတ်မှတ်ပေးသည်။",
            "`piece/3` က ရန်သူ့အရုပ်ရှိသောကွက်နှင့် အမျိုးအစားကို ချိတ်ဆက်ပေးသည်။",
            "`TheirType \\= king` က king ကို ဖယ်ထုတ်သည်။",
            "နောက်ဆုံး `\\+ defended_by(...)` သည် ကာကွယ်သူရှိကြောင်း မသက်သေပြနိုင်မှသာ အခမဲ့စားယူနိုင်သည်ဟု ဆုံးဖြတ်သည်။",
        ],
        "?- free_capture(Square, Type).",
        "`\\+` သည် အပြည့်အစုံသိရှိထားသော board facts ပေါ်တွင်သာ ယုံကြည်စိတ်ချစွာ အသုံးပြုသင့်သည်။ Fact မထည့်ထားခြင်းကို အမှန်တကယ် မရှိခြင်းဟု အလွယ်တကူ မယူဆသင့်ပါ။",
    ),
    exercise(
        3,
        "အပိုင်း ၁ - အခြေခံဒေတာနှင့် တန်ဖိုးတိုက်ဆိုင်ချိတ်ဆက်ခြင်း",
        "နောက်ဆုံးပိုင်းတွင် မလှုပ်ရှားသေးသော king ကို စစ်ဆေးခြင်း",
        "ကိန်းဂဏန်းနှိုင်းယှဉ်ခြင်းနှင့် စာရင်းဝင်မှုစစ်ဆေးခြင်းကို board-state reasoning နှင့် ပေါင်းစပ်ရန်။",
        "လက်ရှိ source တွင် နောက်တန်းကွက်တစ်ကွက်ချင်းစီကို `back_rank_square/1` facts အဖြစ် သိမ်းထားပြီး `sleepy_endgame_king/0` သည် လက်ရှိကစားရမည့်အရောင်ကို အတွင်းတွင် ရယူသည်။",
        code_block("""
back_rank_square(a1). back_rank_square(b1).
back_rank_square(c1). back_rank_square(d1).
back_rank_square(e1). back_rank_square(f1).
back_rank_square(g1). back_rank_square(h1).
back_rank_square(a8). back_rank_square(b8).
back_rank_square(c8). back_rank_square(d8).
back_rank_square(e8). back_rank_square(f8).
back_rank_square(g8). back_rank_square(h8).
        """),
        [
            "Move number 25 နှင့်အထက်ဖြစ်ပြီး လက်ရှိကစားသူ၏ king သည် နောက်တန်းတွင် ရှိနေသေးလျှင် အောင်မြင်မည့် `sleepy_endgame_king/0` ကို ဖြည့်ပါ။",
            "Move number 24 နှင့် 25 တို့တွင် ရလဒ်ကွာခြားပုံကို ဖော်ပြပါ။",
        ],
        """
sleepy_endgame_king :-
    turn(Me),
    move_number(N),
    N >= 25,
    piece(Square, Me, king),
    back_rank_square(Square).
        """,
        [
            "`turn(Me)` က စစ်ဆေးရမည့်အရောင်ကို ယူသည်။",
            "`N >= 25` သည် arithmetic comparison ဖြစ်သဖြင့် `N` ကို `move_number/1` မှ အရင်တန်ဖိုးပေးထားရသည်။",
            "King ရှိရာ `Square` ကိုရယူပြီး `back_rank_square(Square)` fact ရှိမရှိ စစ်ဆေးသည်။",
        ],
        "?- sleepy_endgame_king.",
        "ပူးတွဲမူရင်းစာတွင် `sleepy_endgame_king/1` နှင့် list fact သုံးထားသော်လည်း ဤစာအုပ်တွင် လက်ရှိ repository ရှိ `sleepy_endgame_king/0` နှင့် `back_rank_square/1` ပုံစံကို တစ်သမတ်တည်း အသုံးပြုထားသည်။",
    ),
    exercise(
        4,
        "အပိုင်း ၁ - အခြေခံဒေတာနှင့် တန်ဖိုးတိုက်ဆိုင်ချိတ်ဆက်ခြင်း",
        "ELO အမြင့်ဆုံး အင်ဂျင်ပရိုဖိုင်ကို ရှာဖွေခြင်း",
        "Backtracking နှင့် မအောင်မြင်မှုအပေါ် အခြေခံသော အငြင်းကို အသုံးပြုပြီး အမြင့်ဆုံးတန်ဖိုးကို ဆွဲထုတ်ရန်။",
        "`strongest/2` သည် candidate တစ်ခုကို အရင်ရွေးပြီး ထို candidate ထက် မြင့်သည့် ELO ရှိမရှိ ပြန်ရှာသည်။ ပိုမြင့်သောတန်ဖိုး တစ်ခုခုရှိလျှင် အတွင်း goal အောင်မြင်သဖြင့် `\\+` ကျရှုံးသည်။",
        code_block("""
strongest(Emotion, Elo) :-
    profile(Emotion, _Depth, _Skill, Elo),
    \\+ (profile(_, _D2, _S2, Elo2), Elo2 > Elo).
        """),
        [
            "`calm` ကို candidate အဖြစ်ယူသောအခါ ဘာဖြစ်မည်ကို ခြောက်သွေ့စမ်းသပ်မှုဖြင့် ဖော်ပြပါ။",
            "နောက်ဆုံးပြန်ရမည့် `Emotion` နှင့် `Elo` ကိုရေးပါ။",
        ],
        """
?- strongest(Emotion, Elo).

Emotion = confident,
Elo = 3190.
        """,
        [
            "`calm, 1600` ကိုယူသောအခါ `Elo2 > 1600` ဖြစ်သော focused သို့မဟုတ် confident profile ကိုတွေ့နိုင်သဖြင့် အတွင်း goal အောင်မြင်သည်။ ထို့ကြောင့် `\\+` ကျရှုံးပြီး backtrack လုပ်သည်။",
            "`confident, 3190` ထက် မြင့်သော profile မရှိသဖြင့် အတွင်း goal ကျရှုံးသည်။",
            "အတွင်း goal ကျရှုံးခြင်းကြောင့် `\\+` အောင်မြင်ပြီး `confident, 3190` ကို အဖြေအဖြစ် ပြန်ပေးသည်။",
        ],
        "?- strongest(Emotion, Elo).",
    ),
    exercise(
        5,
        "အပိုင်း ၂ - Chess Advisor စည်းမျဉ်းတည်ဆောက်ခြင်း",
        "တိုက်ခိုက်ခံထားရပြီး ကာကွယ်သူမရှိသော မိမိအရုပ်ကို ရှာဖွေခြင်း",
        "လက်ရှိကစားသူ၏ အရုပ်တစ်ခုကို ရန်သူက တိုက်ခိုက်ထားပြီး မိမိဘက်က ကာကွယ်မထားသော အခြေအနေကို derived predicate အဖြစ် တည်ဆောက်ရန်။",
        "Repository တွင် ဤအဓိပ္ပာယ်အတွက် `hanging_mine/2` ကို အသုံးပြုသည်။ King ကို capture လုပ်သည့် ပုံစံဖြင့် မဆင်ခြင်ရသောကြောင့် king ကို ဖယ်ထုတ်သည်။",
        code_block("""
turn(Me).
other(Me, Them).
piece(Square, Me, Type).
attacked_by(Square, Them).
defended_by(Square, Me).
        """),
        [
            "အထက်ပါ predicate များကို သုံး၍ `hanging_mine(Square, Type)` ကိုရေးပါ။",
            "`\\+ defended_by(Square, Me)` အောင်မြင်ရမည့်အခြေအနေကို ရှင်းပြပါ။",
        ],
        """
hanging_mine(Square, Type) :-
    turn(Me),
    other(Me, Them),
    piece(Square, Me, Type),
    Type \\= king,
    attacked_by(Square, Them),
    \\+ defended_by(Square, Me).
        """,
        [
            "လက်ရှိကစားသူ၏အရောင်ကို `Me`၊ ပြိုင်ဘက်အရောင်ကို `Them` ဟု သတ်မှတ်သည်။",
            "`piece/3` က မိမိအရုပ်များထဲမှ candidate များကို တစ်ခုချင်းထုတ်ပေးသည်။",
            "ရန်သူက ထိုကွက်ကိုတိုက်ခိုက်ကြောင်း သက်သေပြပြီးနောက် မိမိဘက်က ကာကွယ်ကြောင်း မသက်သေပြနိုင်မှသာ rule အောင်မြင်သည်။",
        ],
        "?- hanging_mine(Square, Type).",
    ),
    exercise(
        6,
        "အပိုင်း ၂ - Chess Advisor စည်းမျဉ်းတည်ဆောက်ခြင်း",
        "မူလကွက်တွင် ရှိနေသေးသော minor piece ကို ရှာဖွေခြင်း",
        "စာရင်းဝင်မှုစစ်ဆေးခြင်းနှင့် home-square facts များကို အသုံးပြု၍ opening development ကို အကဲဖြတ်ရန်။",
        "Knight နှင့် bishop တို့ကို minor pieces ဟုခေါ်သည်။ လက်ရှိ source သည် မူလကွက်များကို `home_minor_square/1` fact များအဖြစ် သိမ်းထားသည်။",
        code_block("""
home_minor_square(b1). home_minor_square(g1).
home_minor_square(c1). home_minor_square(f1).
home_minor_square(b8). home_minor_square(g8).
home_minor_square(c8). home_minor_square(f8).
        """),
        [
            "မိမိ knight သို့မဟုတ် bishop တစ်ရုပ်သည် မူလကွက်တွင် ရှိနေသေးပါက အောင်မြင်မည့် `undeveloped_minor/2` ကိုရေးပါ။",
            "`member/2` နှင့် `home_minor_square/1` တို့၏ တာဝန်ကို ခွဲခြားရှင်းပြပါ။",
        ],
        """
undeveloped_minor(Square, Type) :-
    turn(Me),
    piece(Square, Me, Type),
    member(Type, [knight, bishop]),
    home_minor_square(Square).
        """,
        [
            "`member(Type, [knight, bishop])` က အရုပ်အမျိုးအစားကို minor piece နှစ်မျိုးအတွင်း ကန့်သတ်သည်။",
            "`home_minor_square(Square)` က လက်ရှိကွက်သည် မူလကွက်ရှစ်ကွက်ထဲမှ တစ်ကွက်ဟုတ်မဟုတ် စစ်ဆေးသည်။",
            "အရောင်ကို `piece(Square, Me, Type)` က စစ်ထားပြီးဖြစ်သောကြောင့် အခြားအရောင်၏ home square ပေါ်တွင် မိမိအရုပ်ရောက်နေသည့် ထူးခြားအခြေအနေကိုပါ source rule က undeveloped ဟုယူနိုင်ကြောင်း သတိပြုရမည်။",
        ],
        "?- undeveloped_minor(Square, Type).",
    ),
    exercise(
        7,
        "အပိုင်း ၂ - Chess Advisor စည်းမျဉ်းတည်ဆောက်ခြင်း",
        "ဦးစားပေးအဆင့်ပါ အကြံပြုချက်များ ထုတ်ပေးခြင်း",
        "Derived predicates များကို `advice(Priority, Category, Text)` သို့ ချိတ်ဆက်ပြီး အရေးကြီးမှုအလိုက် အကြံပြုချက်ထုတ်ရန်။",
        "SENTIO တွင် priority ကိန်းကြီးလေ ပိုအရေးကြီးလေဖြစ်သည်။ လက်ရှိ source အရ check သည် 99၊ မိမိ hanging piece သည် 95၊ free capture သည် 90 ဖြစ်သည်။",
        code_block("""
advice(Priority, Category, Text).
hanging_mine(Square, Type).
in_check(Color).
        """),
        [
            "King check ဖြစ်နေပါက safety category ဖြင့် priority 99 အကြံပြုချက်ရေးပါ။",
            "မိမိအရုပ် hanging ဖြစ်နေပါက tactics category ဖြင့် priority 95 နှင့် ကွက်/အမျိုးအစားပါဝင်သည့် မြန်မာစာသားကို ဖန်တီးပါ။",
        ],
        """
advice(99, safety,
       'သင်၏ king သည် check ဖြစ်နေသည်။ အခြားအရာမလုပ်မီ အန္တရာယ်ကို ဖြေရှင်းပါ။') :-
    turn(Me),
    in_check(Me).

advice(95, tactics, Text) :-
    hanging_mine(Square, Type),
    format(atom(Text),
           'သင်၏ ~w သည် ~w ကွက်တွင် တိုက်ခိုက်ခံထားရပြီး ကာကွယ်သူမရှိပါ။',
           [Type, Square]).
        """,
        [
            "ပထမ rule သည် လက်ရှိကစားသူကိုသာ `in_check/1` ဖြင့် စစ်ဆေးသည်။",
            "ဒုတိယ rule သည် `hanging_mine/2` မှရသော `Type` နှင့် `Square` ကို `format/3` ၏ `~w` placeholder များထဲသို့ ထည့်သည်။",
            "Backend က ရလဒ်များကို priority အကြီးမှအသေး စီပေးသဖြင့် safety သတိပေးချက်သည် tactics ထက် အရင်ပြမည်။",
        ],
        "?- advice(Priority, Category, Text).",
    ),
    exercise(
        8,
        "အပိုင်း ၂ - Chess Advisor စည်းမျဉ်းတည်ဆောက်ခြင်း",
        "ELO အနိမ့်ဆုံး profile နှစ်ခုကို backtracking ဖြင့် ရယူခြင်း",
        "တန်ဖိုးတူ အနိမ့်ဆုံး profile များအားလုံးကို `weakest/2` က မည်သို့ ပြန်ပေးသည်ကို နားလည်ရန်။",
        "`stressed` နှင့် `frustrated` တို့တွင် ELO 1320 တူညီသည်။ `weakest/2` သည် လက်ရှိ candidate ထက် ပိုနိမ့်သော ELO တစ်ခုခုရှိမရှိသာ စစ်သောကြောင့် အနိမ့်ဆုံးတန်ဖိုးတူ candidate နှစ်ခုစလုံး အောင်မြင်နိုင်သည်။",
        code_block("""
weakest(Emotion, Elo) :-
    profile(Emotion, _Depth, _Skill, Elo),
    \\+ (profile(_, _D2, _S2, Elo2), Elo2 < Elo).
        """),
        [
            "ပထမအဖြေ `stressed` ရပုံကို အဆင့်လိုက်ရှင်းပြပါ။",
            "`;` နှိပ်၍ backtrack လုပ်သောအခါ `frustrated` ကို ထပ်ရပုံကိုရှင်းပြပါ။",
            "`calm` အဘယ်ကြောင့် မအောင်မြင်သနည်း။",
        ],
        """
?- weakest(Emotion, Elo).

Emotion = stressed,
Elo = 1320 ;

Emotion = frustrated,
Elo = 1320 ;

false.
        """,
        [
            "`stressed, 1320` ထက် နိမ့်သော ELO မရှိသဖြင့် အတွင်း goal ကျရှုံးပြီး `\\+` အောင်မြင်သည်။",
            "Backtracking ပြုလုပ်လျှင် `frustrated, 1320` ကို candidate အဖြစ်ယူသည်။ ထိုတန်ဖိုးထက်လည်း နိမ့်သော ELO မရှိသဖြင့် ဒုတိယအဖြေရသည်။",
            "`calm, 1600` အတွက် 1320 ရှိသော profile ကို တွေ့နိုင်သဖြင့် အတွင်း goal အောင်မြင်ပြီး `\\+` ကျရှုံးသည်။",
        ],
        "?- weakest(Emotion, Elo).",
    ),
    exercise(
        9,
        "အပိုင်း ၃ - စာမေးပွဲနှင့် Assignment ပုံစံ",
        "Chess term များ၏ တန်ဖိုးတိုက်ဆိုင်ချိတ်ဆက်မှုကို စစ်ဆေးခြင်း",
        "Functor, arity, constant, variable နှင့် occurs-check တို့ကို အသုံးပြုပြီး most general unifier ကို ဆုံးဖြတ်ရန်။",
        "Term နှစ်ခုသည် တည်ဆောက်ပုံတူပြီး variable များကို သင့်တော်သောတန်ဖိုးဖြင့် အစားထိုးကာ တူညီအောင်လုပ်နိုင်လျှင် unify ဖြစ်သည်။ Variable တစ်ခုကို ၎င်းကိုယ်တိုင်ပါဝင်သော finite structure နှင့် ချိတ်ဆက်ခြင်းကို occurs-check က တားဆီးသည်။",
        code_block("""
1) piece(e4, white, pawn)
   piece(X,  white, Y)

2) attacks(Square, pawn(Color))
   attacks(e4,     Color)

3) move(state(Square, onbox, Square, hasnot), grasp,
        state(Square, onbox, Square, has))
   move(state(e4, onbox, e4, hasnot), grasp,
        state(e4, onbox, e4, has))
        """),
        [
            "အတွဲတစ်ခုချင်းစီ unify ဖြစ်/မဖြစ် ဆုံးဖြတ်ပါ။",
            "ဖြစ်ပါက most general unifier နှင့် နောက်ဆုံး term ကိုရေးပါ။ မဖြစ်ပါက အကြောင်းပြချက်ရေးပါ။",
        ],
        """
1) X = e4, Y = pawn
   piece(e4, white, pawn)

2) Finite-tree unification with occurs-check: မဖြစ်ပါ။
   Square = e4 သတ်မှတ်ပြီးနောက် Color = pawn(Color)
   လိုအပ်သဖြင့် occurs-check ကျရှုံးသည်။

3) Square = e4
   move(state(e4, onbox, e4, hasnot), grasp,
        state(e4, onbox, e4, has))
        """,
        [
            "အတွဲ ၁ တွင် functor နှင့် arity တူပြီး constant များလည်း မဆန့်ကျင်သောကြောင့် variable နှစ်ခုကို တိုက်ရိုက်ချိတ်ဆက်နိုင်သည်။",
            "အတွဲ ၂ တွင် `Color` ကို `pawn(Color)` နှင့် ချိတ်ဆက်ရသဖြင့် finite term တစ်ခုအဖြစ် မဖြစ်နိုင်ပါ။",
            "အတွဲ ၃ တွင် `Square` ပေါ်လာသည့်နေရာတိုင်းကို `e4` တန်ဖိုးတစ်ခုတည်းဖြင့် တစ်သမတ်တည်း အစားထိုးနိုင်သည်။",
        ],
        """
?- unify_with_occurs_check(
       attacks(Square, pawn(Color)),
       attacks(e4, Color)).
false.
        """,
        "SWI-Prolog ၏ ပုံမှန် `=/2` သည် rational tree ကို ခွင့်ပြုနိုင်သဖြင့် `Color = pawn(Color)` ကို cyclic term အဖြစ် အောင်မြင်စေနိုင်သည်။ စာအုပ်သဘောတရားအတိုင်း finite term ကို စစ်လိုလျှင် `unify_with_occurs_check/2` ကို အသုံးပြုပါ။",
    ),
    exercise(
        10,
        "အပိုင်း ၃ - စာမေးပွဲနှင့် Assignment ပုံစံ",
        "Knight လမ်းကြောင်းကို ထပ်မနင်းဘဲ ရှာဖွေခြင်း",
        "ဝင်္ကပါရှာဖွေမှုနည်းနှင့် visited list ကို chess knight ရွှေ့ကွက်များတွင် အသုံးချရန်။",
        "`jump/2` သည် knight တစ်လှည့်ရွှေ့နိုင်သော နောက်ကွက်များကို ထုတ်ပေးသည်ဟု ယူဆပါ။ ရှာဖွေမှုသည် depth-first ဖြစ်ပြီး visited list မပါလျှင် ကွက်ဟောင်းများသို့ ပြန်လည်ဝင်ရောက်ကာ မဆုံးနိုင်သောလမ်းကြောင်း ဖြစ်နိုင်သည်။",
        code_block("jump(From, To) :- ... ."),
        [
            "`go_knight(Start, Goal, VisitedList, Path)` ကိုရေးပါ။",
            "`Path` ကို start မှ goal အစီအစဉ်မှန်ဖြင့် ပြန်ပေးပါ။",
            "ဤ rule က အတိုဆုံးလမ်းကြောင်းကို အာမခံ/မအာမခံ ရှင်းပြပါ။",
        ],
        """
go_knight(Start, Goal, Visited, Path) :-
    knight_path(Start, Goal, [Start|Visited], Reversed),
    reverse(Reversed, Path).

knight_path(Goal, Goal, Visited, Visited).

knight_path(Current, Goal, Visited, Path) :-
    jump(Current, Next),
    \\+ memberchk(Next, Visited),
    knight_path(Next, Goal, [Next|Visited], Path).
        """,
        [
            "အစကွက်ကို visited list ထဲ အရင်ထည့်ပြီး အတွင်း helper rule ကိုခေါ်သည်။",
            "လက်ရှိကွက်နှင့် ပန်းတိုင်တူသွားလျှင် base case အောင်မြင်ပြီး စုထားသော reverse path ကို ပြန်ပေးသည်။",
            "Recursive case တွင် `jump/2` ဖြင့် နောက်ကွက်ရွေးပြီး `memberchk/2` ဖြင့် မရောက်ဖူးသေးကြောင်း စစ်သည်။",
            "Depth-first search ဖြစ်သောကြောင့် ပထမတွေ့သည့်လမ်းကိုပေးသော်လည်း အတိုဆုံးလမ်းကို မအာမခံပါ။ အတိုဆုံးလမ်းအတွက် breadth-first search လိုအပ်သည်။",
        ],
        "?- go_knight(a1, h8, [], Path).",
    ),
    exercise(
        11,
        "အပိုင်း ၃ - စာမေးပွဲနှင့် Assignment ပုံစံ",
        "ပထမအဆင့်ယုတ္တိဝါကျမှ Prolog rule နှင့် ဆွဲထုတ်သစ်ပင် တည်ဆောက်ခြင်း",
        "Implication, conjunction, မအောင်မြင်မှုအပေါ် အခြေခံသော အငြင်းနှင့် backward chaining ကို ချိတ်ဆက်နားလည်ရန်။",
        "`A ∧ B ⇒ C` ကို Prolog တွင် `C :- A, B.` ဟုရေးသည်။ Prolog ၏ `\\+ defended(Y)` သည် classical negation မဟုတ်ဘဲ `defended(Y)` ကို database မှ သက်သေမပြနိုင်ခြင်းကို ဆိုလိုသည်။",
        code_block("""
∀x∀y (Piece(x) ∧ OpponentPiece(y) ∧
      Attacked(y,x) ∧ ¬Defended(y)
      ⇒ Hanging(y))

piece(white_rook).
opponent_piece(black_knight).
attacked(black_knight, white_rook).
        """),
        [
            "ယုတ္တိဝါကျကို Prolog rule အဖြစ်ပြောင်းပါ။",
            "`?- hanging(black_knight).` ကို backward chaining ဖြင့် ဖြေရှင်းသည့် ဆွဲထုတ်သစ်ပင်ရေးပါ။",
        ],
        """
hanging(Y) :-
    piece(X),
    opponent_piece(Y),
    attacked(Y, X),
    \\+ defended(Y).

?- hanging(black_knight).
        """,
        [
            "Goal `hanging(black_knight)` နှင့် rule head ကိုတိုက်ဆိုင်ရာ `Y = black_knight` ရသည်။",
            "`piece(X)` မှ `X = white_rook` ရသည်။",
            "`opponent_piece(black_knight)` နှင့် `attacked(black_knight, white_rook)` facts နှစ်ခုစလုံး အောင်မြင်သည်။",
            "`defended(black_knight)` ကို သက်သေပြနိုင်သော fact/rule မရှိသဖြင့် အတွင်း goal ကျရှုံးပြီး `\\+` အောင်မြင်သည်။ ထို့ကြောင့် နောက်ဆုံးအဖြေ `true` ဖြစ်သည်။",
        ],
        """
hanging(black_knight)
└─ piece(X)                         X = white_rook  ✓
   └─ opponent_piece(black_knight)                  ✓
      └─ attacked(black_knight, white_rook)         ✓
         └─ \\+ defended(black_knight)
            └─ defended(black_knight)               ✗
               အငြင်းအောင်မြင်                       ✓
        """,
        "Database မပြည့်စုံလျှင် `defended/1` fact မရှိခြင်းကို အမှန်တကယ် ကာကွယ်သူမရှိခြင်းဟု မှားယွင်းသတ်မှတ်နိုင်သည်။ ဤသည်မှာ closed-world assumption ၏ အရေးကြီးသော ကန့်သတ်ချက်ဖြစ်သည်။",
    ),
    exercise(
        12,
        "အပိုင်း ၃ - စာမေးပွဲနှင့် Assignment ပုံစံ",
        "Check ဖြစ်နေစဉ် tactics အကြံပြုချက်များကို cut-fail ဖြင့် ပိတ်ဆို့ခြင်း",
        "Cut (`!`) ၏ scope နှင့် fail ကို နားလည်ပြီး အခြား category များကို မထိခိုက်စေဘဲ tactics rule များကိုသာ တားဆီးရန်။",
        "`!, fail` ပုံစံသည် လက်ရှိ predicate အတွင်းရှိ နောက်ထပ် clause များသို့ backtrack မလုပ်နိုင်အောင် ဖြတ်ပြီး ချက်ချင်းကျရှုံးစေသည်။ `advice/3` အားလုံးပေါ်တွင် တိုက်ရိုက် cut လုပ်လျှင် opening/endgame အကြံပြုချက်များပါ မတော်တဆ ပိတ်နိုင်သဖြင့် tactics ကို helper predicate အဖြစ် ခွဲထားရသည်။",
        code_block("""
advice(99, safety, Text) :- ... .
advice(90, tactics, Text) :- ... .
        """),
        [
            "Check ဖြစ်နေစဉ် tactics အကြံပြုချက်များအားလုံး ကျရှုံးစေမည့် cut-fail guard ကိုရေးပါ။",
            "Safety နှင့် အခြား category များ ဆက်လက်မေးမြန်းနိုင်စေရန် predicate scope ကို မှန်ကန်စွာခွဲပါ။",
        ],
        """
advice(99, safety,
       'သင်၏ king သည် check ဖြစ်နေသည်။ အန္တရာယ်ကို အရင်ဖြေရှင်းပါ။') :-
    turn(Me),
    in_check(Me).

advice(Priority, tactics, Text) :-
    tactical_advice(Priority, Text).

tactical_advice(_, _) :-
    turn(Me),
    in_check(Me),
    !,
    fail.

tactical_advice(90,
                'ရန်သူ့ queen ကို စားယူနိုင်သည်။') :-
    can_capture_queen.
        """,
        [
            "`advice/3` သည် tactics category အတွက် helper ကိုသာခေါ်သည်။",
            "Check ဖြစ်နေပါက `tactical_advice/2` ၏ ပထမ clause တွင် `!` ရောက်ပြီး ထို predicate ၏ နောက် clause များသို့ backtrack မလုပ်နိုင်တော့ပါ။",
            "နောက်က `fail` ကြောင့် tactics branch တစ်ခုလုံး ကျရှုံးသည်။",
            "Cut ၏သက်ရောက်မှုသည် helper predicate အတွင်းသာရှိသောကြောင့် `advice/3` ၏ safety, opening, strategy နှင့် endgame category များကို မပိတ်ဆို့ပါ။",
        ],
        """
?- advice(99, safety, Text).
?- advice(Priority, tactics, Text).
        """,
        "လက်တွေ့စနစ်တွင် `\\+ in_check(Me)` guard သုံးခြင်းသည် ပိုရိုးရှင်းနိုင်သည်။ ဤလေ့ကျင့်ခန်းတွင် cut-fail ၏ control effect ကို သီးသန့်လေ့လာနိုင်ရန် helper predicate နည်းကို အသုံးပြုထားသည်။",
    ),
]


CSS = r"""
@page { size: A4; margin: 18mm 17mm 20mm 17mm; }
* { box-sizing: border-box; }
html { color: #18212f; background: #eef1f4; }
body {
  margin: 0;
  font-family: "Noto Sans Myanmar", "Myanmar Sangam MN", sans-serif;
  font-size: 10.4pt;
  line-height: 1.72;
  background: white;
}
.cover {
  min-height: 257mm;
  margin: -18mm -17mm -20mm -17mm;
  padding: 25mm 19mm 19mm;
  color: #f8fafc;
  background: #111827;
  page-break-after: always;
  position: relative;
  overflow: hidden;
}
.cover::after {
  content: "";
  position: absolute;
  right: -35mm;
  bottom: -35mm;
  width: 125mm;
  height: 125mm;
  border: 1px solid rgba(245, 158, 11, .34);
  transform: rotate(45deg);
}
.brand { color: #f59e0b; font-weight: 800; letter-spacing: 1.8px; font-size: 10pt; }
.cover h1 { font-family: "Noto Serif Myanmar", serif; font-size: 29pt; line-height: 1.35; margin: 30mm 0 5mm; max-width: 160mm; }
.cover .subtitle { font-size: 14pt; line-height: 1.65; color: #dbe4ef; max-width: 150mm; }
.cover .meta { margin-top: 17mm; width: 112mm; padding: 6mm; border-left: 3px solid #f59e0b; background: #1f2937; }
.cover .meta b { color: #fbbf24; }
.board { position: absolute; right: 17mm; top: 21mm; width: 44mm; height: 44mm; display: grid; grid-template-columns: repeat(8,1fr); border: 2px solid #f59e0b; }
.sq { width: 5.25mm; height: 5.25mm; }
.sq.light { background: #e5e7eb; }
.sq.dark { background: #4b5563; }
.contents, .intro, .appendix { page-break-after: always; }
.contents h1, .intro h1, .appendix h1 { font-family: "Noto Serif Myanmar", serif; color: #111827; font-size: 22pt; margin: 0 0 8mm; }
.toc-part { margin: 0 0 7mm; padding: 5mm 6mm; border-left: 4px solid #f59e0b; background: #f8fafc; break-inside: avoid; }
.toc-part h2 { font-size: 13pt; margin: 0 0 2mm; color: #92400e; }
.toc-part ol { margin: 0 0 0 6mm; }
.intro-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; }
.intro-card { border: 1px solid #d9e0e8; border-radius: 3mm; padding: 5mm; background: #fbfcfd; break-inside: avoid; }
.intro-card h2 { margin: 0 0 2mm; font-size: 12pt; color: #1e3a5f; }
.exercise { page-break-before: always; }
.eyebrow { display: inline-block; padding: 1.7mm 3mm; border-radius: 99px; background: #fff3d6; color: #92400e; font-size: 8.5pt; font-weight: 700; }
.exercise h2 { font-family: "Noto Serif Myanmar", serif; font-size: 20pt; line-height: 1.42; margin: 5mm 0 4mm; color: #111827; }
h3 { font-size: 11.2pt; margin: 5mm 0 1.5mm; color: #1e3a5f; break-after: avoid; }
p { margin: 0 0 3mm; }
ol, ul { margin: 1mm 0 3mm 6mm; padding-left: 5mm; }
li { margin: 0 0 1.5mm; }
.goal, .given, .note { padding: 4mm 5mm; border-radius: 2.5mm; break-inside: avoid; }
.goal { background: #edf5fb; border-left: 4px solid #2563eb; }
.given { background: #f8fafc; border: 1px solid #d9e0e8; }
.note { margin-top: 4mm; background: #fff8e8; border: 1px solid #f3ce77; color: #713f12; }
.solution { margin-top: 6mm; padding: 5mm; background: #f2f8f4; border: 1px solid #b9d8c4; border-radius: 3mm; }
.solution-label { display: inline-block; margin-bottom: 2mm; padding: 1.5mm 3mm; border-radius: 99px; background: #166534; color: white; font-weight: 800; font-size: 9pt; }
pre { margin: 2mm 0 4mm; padding: 4mm; border-radius: 2mm; background: #111827; color: #f8fafc; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; line-height: 1.48; font-size: 8.3pt; break-inside: avoid; }
code { font-family: Menlo, Monaco, "Noto Sans Myanmar", monospace; }
.given pre { margin: 0; }
.appendix table { width: 100%; border-collapse: collapse; margin-top: 4mm; }
.appendix th, .appendix td { border: 1px solid #cbd5e1; padding: 2.7mm; vertical-align: top; }
.appendix th { background: #1e3a5f; color: white; text-align: left; }
.appendix tr:nth-child(even) td { background: #f8fafc; }
.small { font-size: 8.8pt; color: #475569; }
"""


def board_html() -> str:
    squares = []
    for row in range(8):
        for col in range(8):
            squares.append(f'<span class="sq {"light" if (row + col) % 2 == 0 else "dark"}"></span>')
    return '<div class="board">' + "".join(squares) + "</div>"


def build_html() -> str:
    toc = """
    <section class="contents">
      <h1>မာတိကာ</h1>
      <div class="toc-part">
        <h2>အပိုင်း ၁ - အခြေခံဒေတာနှင့် တန်ဖိုးတိုက်ဆိုင်ချိတ်ဆက်ခြင်း</h2>
        <ol>
          <li>စိတ်ခံစားမှုအလိုက် အင်ဂျင်ပရိုဖိုင်</li>
          <li>အခမဲ့စားယူနိုင်သော ရန်သူ့အရုပ်</li>
          <li>နောက်ဆုံးပိုင်းတွင် မလှုပ်ရှားသေးသော king</li>
          <li>ELO အမြင့်ဆုံး အင်ဂျင်ပရိုဖိုင်</li>
        </ol>
      </div>
      <div class="toc-part">
        <h2>အပိုင်း ၂ - Chess Advisor စည်းမျဉ်းတည်ဆောက်ခြင်း</h2>
        <ol start="5">
          <li>ကာကွယ်သူမရှိသော မိမိအရုပ်</li>
          <li>မူလကွက်တွင် ရှိနေသေးသော minor piece</li>
          <li>ဦးစားပေးအဆင့်ပါ အကြံပြုချက်များ</li>
          <li>ELO အနိမ့်ဆုံး profile နှစ်ခု</li>
        </ol>
      </div>
      <div class="toc-part">
        <h2>အပိုင်း ၃ - စာမေးပွဲနှင့် Assignment ပုံစံ</h2>
        <ol start="9">
          <li>Chess term များ၏ unification</li>
          <li>Knight လမ်းကြောင်းရှာဖွေခြင်း</li>
          <li>ယုတ္တိဝါကျ၊ Prolog rule နှင့် ဆွဲထုတ်သစ်ပင်</li>
          <li>Check ဖြစ်နေစဉ် tactics ကို cut-fail ဖြင့် ပိတ်ခြင်း</li>
        </ol>
      </div>
    </section>
    """
    intro = """
    <section class="intro">
      <h1>ဤစာအုပ်ကို အသုံးပြုပုံ</h1>
      <p>ဤလက်တွေ့လေ့ကျင့်ခန်းစာအုပ်သည် ပူးတွဲစာနှစ်စောင်နှင့် ထပ်မံပေးထားသော စာမေးပွဲ/assignment ပုံစံ လေ့ကျင့်ခန်းများကို စုစည်းထားခြင်းဖြစ်သည်။ စုစုပေါင်း လေ့ကျင့်ခန်း ၁၂ ခုကို တစ်သမတ်တည်းသော ပုံစံဖြင့် ပြန်လည်ဖွဲ့စည်းထားသည်။</p>
      <div class="intro-grid">
        <div class="intro-card"><h2>၁။ ပုစ္ဆာကို အရင်ဖြေပါ</h2><p>“အဖြေ” အပိုင်းကို မကြည့်မီ ပေးထားချက်နှင့် လုပ်ဆောင်ရန်ကို အသုံးပြုပြီး ကိုယ်တိုင် code သို့မဟုတ် ဆွဲထုတ်အဆင့်များ ရေးပါ။</p></div>
        <div class="intro-card"><h2>၂။ Predicate အမည်ကို သေချာစစ်ပါ</h2><p>`name/arity` ပုံစံတွင် slash နောက်က ကိန်းသည် argument အရေအတွက်ဖြစ်သည်။ ဥပမာ `profile/4`, `advice/3`, `sleepy_endgame_king/0`။</p></div>
        <div class="intro-card"><h2>၃။ Query ဖြင့် စမ်းပါ</h2><p>လေ့ကျင့်ခန်းတိုင်း၏ နောက်ဆုံးရှိ စမ်းသပ်မေးမြန်းချက်ကို SWI-Prolog တွင် အသုံးပြု၍ ရလဒ်နှင့် backtracking ကို ကြည့်ပါ။</p></div>
        <div class="intro-card"><h2>၄။ လက်ရှိ source နှင့် ကိုက်ညီမှု</h2><p>နမူနာများကို `prolog/ai_system.pl` တွင် ၂၀၂၆-၀၈-၃၁ ရက်ရှိ predicate များနှင့် profile တန်ဖိုးများအတိုင်း ညှိထားသည်။</p></div>
      </div>
      <div class="note"><b>ဘာသာစကားမှတ်ချက်</b><br>ရှင်းလင်းစာသား၊ ခေါင်းစဉ်နှင့် အသုံးပြုသူမြင်ရသော နမူနာ message များကို မြန်မာဘာသာဖြင့် ရေးထားသည်။ Prolog syntax, predicate name, variable, atom နှင့် chess square များသည် run လုပ်နိုင်ရန် မူရင်း Latin identifier ပုံစံအတိုင်း ထားရှိသည်။</div>
    </section>
    """
    appendix = """
    <section class="appendix">
      <h1>အနှစ်ချုပ်နှင့် ကိုယ်တိုင်စစ်ဆေးရန်စာရင်း</h1>
      <table>
        <thead><tr><th>သဘောတရား</th><th>အဓိကအမှတ်</th><th>ဆိုင်ရာလေ့ကျင့်ခန်း</th></tr></thead>
        <tbody>
          <tr><td>တန်ဖိုးတိုက်ဆိုင်ချိတ်ဆက်ခြင်း</td><td>Functor, arity နှင့် argument များကို တစ်သမတ်တည်း တိုက်ဆိုင်ရသည်။</td><td>၁၊ ၉</td></tr>
          <tr><td>မအောင်မြင်မှုအပေါ် အခြေခံသော အငြင်း</td><td>`\\+ Goal` သည် Goal ကို သက်သေမပြနိုင်မှသာ အောင်မြင်သည်။</td><td>၂၊ ၄၊ ၅၊ ၈၊ ၁၁</td></tr>
          <tr><td>စာရင်းနှင့် ကွက်ဝင်မှု</td><td>`member/2` သို့မဟုတ် fact predicate ဖြင့် သတ်မှတ်အစုထဲ ဝင်/မဝင် စစ်နိုင်သည်။</td><td>၃၊ ၆၊ ၁၀</td></tr>
          <tr><td>Backward chaining</td><td>မေးမြန်းချက်မှ rule head သို့ပြန်ချိတ်ပြီး body goals များကို ဘယ်မှညာ စစ်သည်။</td><td>၄၊ ၈၊ ၁၁</td></tr>
          <tr><td>Cut-fail</td><td>Cut ၏ scope ကို helper predicate ဖြင့် ကန့်သတ်ပြီး မလိုလားသော backtracking ကိုသာ တားရသည်။</td><td>၁၂</td></tr>
        </tbody>
      </table>
      <h2>ပြီးမြောက်မှုစစ်ဆေးရန်</h2>
      <ul>
        <li>လေ့ကျင့်ခန်း ၁၂ ခုလုံး၏ query ကို ကိုယ်တိုင်ပြန်ရေးနိုင်သည်။</li>
        <li>`\\+` နှင့် classical negation မတူပုံကို ဥပမာတစ်ခုဖြင့်ရှင်းပြနိုင်သည်။</li>
        <li>Depth-first search သည် အတိုဆုံးလမ်းကို မအာမခံကြောင်း ရှင်းပြနိုင်သည်။</li>
        <li>Ordinary SWI-Prolog unification နှင့် occurs-check ပါသော unification ကွာခြားပုံကို သိသည်။</li>
        <li>Cut ကို `advice/3` အားလုံးပေါ် မတော်တဆ သက်ရောက်မစေရန် scope ခွဲနိုင်သည်။</li>
      </ul>
      <p class="small">အရင်းအမြစ် - ပူးတွဲပေးထားသော လေ့ကျင့်ခန်းစာနှစ်စောင်၊ အသုံးပြုသူပေးထားသော စာမေးပွဲ/assignment လေ့ကျင့်ခန်း ၄ ခုနှင့် လက်ရှိ `prolog/ai_system.pl`။</p>
    </section>
    """
    return f"""<!doctype html>
<html lang="my">
<head><meta charset="utf-8"><title>SENTIO Chess Prolog လက်တွေ့လေ့ကျင့်ခန်းစာအုပ်</title><style>{CSS}</style></head>
<body>
  <section class="cover">
    {board_html()}
    <div class="brand">SENTIO · CHESS ADVISOR</div>
    <h1>Chess Prolog<br>လက်တွေ့လေ့ကျင့်ခန်းစာအုပ်</h1>
    <div class="subtitle">စိတ်ခံစားမှုနှင့် လိုက်လျောညီထွေသော Chess Advisor Engine ကို အခြေခံသည့် စနစ်တကျ လေ့ကျင့်ခန်း ၁၂ ခု</div>
    <div class="meta"><b>ပါဝင်သည့်အကြောင်းအရာ</b><br>တန်ဖိုးတိုက်ဆိုင်ချိတ်ဆက်ခြင်း · စာရင်းဝင်မှု · မအောင်မြင်မှုအပေါ် အခြေခံသော အငြင်း · လမ်းကြောင်းရှာဖွေခြင်း · ဆွဲထုတ်သစ်ပင် · Cut-Fail</div>
  </section>
  {toc}
  {intro}
  {''.join(EXERCISES)}
  {appendix}
</body>
</html>"""


def main() -> None:
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    HTML_PATH.write_text(build_html(), encoding="utf-8")
    print(HTML_PATH)
    print(RAW_PDF_PATH)
    print(FINAL_PDF_PATH)


if __name__ == "__main__":
    main()
