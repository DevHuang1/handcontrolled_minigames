from reportlab.pdfgen import canvas
from reportlab.lib import colors
from reportlab.lib.pagesizes import landscape
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.lib.utils import ImageReader
from pathlib import Path

OUT = Path('/Users/yuza/chess-agent-v2/output/pdf/CS_revised.pdf')
OUT.parent.mkdir(parents=True, exist_ok=True)
W, H = 1440, 810
NAVY = colors.HexColor('#091426')
PANEL = colors.HexColor('#10223b')
PANEL2 = colors.HexColor('#132a46')
WHITE = colors.HexColor('#f4f7fb')
MUTED = colors.HexColor('#9fb0c7')
CYAN = colors.HexColor('#4dd8ff')
ORANGE = colors.HexColor('#ffb35c')
GREEN = colors.HexColor('#61e6a7')
RED = colors.HexColor('#ff7f86')

def wrap(text, font, size, max_width):
    words = text.split()
    lines, line = [], ''
    for word in words:
        trial = f'{line} {word}'.strip()
        if stringWidth(trial, font, size) <= max_width:
            line = trial
        else:
            if line: lines.append(line)
            line = word
    if line: lines.append(line)
    return lines

def text(c, x, y, value, size=22, color=WHITE, font='Helvetica', leading=None, max_width=None):
    leading = leading or size * 1.28
    lines = []
    for paragraph in str(value).split('\n'):
        lines += wrap(paragraph, font, size, max_width) if max_width else [paragraph]
    c.setFillColor(color); c.setFont(font, size)
    for line in lines:
        c.drawString(x, y, line); y -= leading
    return y

def slide(c, title, kicker=None, page=None):
    c.setFillColor(NAVY); c.rect(0, 0, W, H, fill=1, stroke=0)
    c.setFillColor(CYAN); c.rect(54, 54, 7, H-108, fill=1, stroke=0)
    if kicker: text(c, 96, 745, kicker.upper(), 14, CYAN, 'Helvetica-Bold')
    text(c, 96, 700, title, 38, WHITE, 'Helvetica-Bold', max_width=1240)
    c.setStrokeColor(colors.HexColor('#263b56')); c.line(96, 654, 1340, 654)
    text(c, 96, 28, 'SENTIO  ·  CST-4104  ·  Group-8  ·  Section-D', 12, MUTED)
    if page: text(c, 1320, 28, str(page), 12, MUTED)

def bullet_list(c, items, x, y, width, accent=CYAN, size=22, gap=62):
    for item in items:
        c.setFillColor(accent); c.circle(x+7, y+7, 6, fill=1, stroke=0)
        y = text(c, x+30, y, item, size, WHITE, max_width=width-30) - gap + size*1.28
    return y

def card(c, x, y, w, h, title, body, accent=CYAN):
    c.setFillColor(PANEL); c.roundRect(x, y-h, w, h, 16, fill=1, stroke=0)
    c.setFillColor(accent); c.rect(x, y-7, 8, h-26, fill=1, stroke=0)
    text(c, x+28, y-42, title, 23, WHITE, 'Helvetica-Bold', max_width=w-55)
    text(c, x+28, y-91, body, 17, MUTED, leading=25, max_width=w-55)

def architecture(c, page):
    slide(c, 'System architecture', 'How every layer connects', page)
    layers = [
        ('BROWSER', 'React chessboard\nFace analysis + webcam\nCoach panel · Three.js arena', CYAN),
        ('NEXT.JS SERVER', '/api/bot-move\n/api/coach · /api/transcribe\n/api/tts · HTTP/JSON', ORANGE),
        ('PYTHON BACKEND', 'FastAPI + Uvicorn\nStockfish pool\nWhisper · SWI-Prolog/pyswip', GREEN),
    ]
    x, y, w, h = 160, 575, 1100, 130
    for i,(name,body,accent) in enumerate(layers):
        card(c, x, y-i*165, w, h, name, body, accent)
        if i < 2:
            c.setStrokeColor(MUTED); c.setLineWidth(3); c.line(W/2, y-i*165-h-5, W/2, y-i*165-h-32)
            c.setFillColor(MUTED); c.line(W/2-8, y-i*165-h-25, W/2, y-i*165-h-32); c.line(W/2+8, y-i*165-h-25, W/2, y-i*165-h-32)
    text(c, 170, 92, 'Shared contracts: FEN, legal moves, emotion profile, JSON responses, and audio bytes.', 18, MUTED)

def tech_slide(c, page, name, role, flow, details, accent=CYAN):
    slide(c, name, 'System architecture · component', page)
    card(c, 100, 565, 560, 340, 'ROLE IN SENTIO', role, accent)
    card(c, 700, 565, 560, 340, 'REQUEST / DATA FLOW', flow, ORANGE)
    text(c, 100, 175, 'Implementation details', 25, WHITE, 'Helvetica-Bold')
    bullet_list(c, details, 110, 130, 1160, accent, 19, 35)

def build():
    c = canvas.Canvas(str(OUT), pagesize=(W,H))
    page = 1
    # cover
    c.setFillColor(NAVY); c.rect(0,0,W,H,fill=1,stroke=0); c.setFillColor(CYAN); c.circle(1160,590,220,fill=1,stroke=0); c.setFillColor(NAVY); c.circle(1160,590,175,fill=1,stroke=0)
    text(c,96,650,'AI PROJECT  ·  2026',16,CYAN,'Helvetica-Bold'); text(c,96,560,'SENTIO',74,WHITE,'Helvetica-Bold'); text(c,100,492,'An Emotion-Adaptive Chess AI Agent',32,ORANGE,'Helvetica-Bold'); text(c,100,420,'Adaptive difficulty · Explainable coaching · Burmese voice · 3D interaction',21,MUTED,max_width=760); text(c,100,90,'Presented by Group-8  ·  Section-D  ·  University of Information Technology',15,MUTED); c.showPage()
    # context pages
    slide(c,'Team & responsibilities','Project context',2); card(c,110,580,560,250,'Architecture & emotion AI','Emotion pipeline, system architecture, Prolog integration, and 3D coordination.',CYAN); card(c,770,580,560,250,'Voice & coaching','Burmese voice interaction, move parsing, coaching concept, and user experience.',ORANGE); c.showPage()
    slide(c,'What we will cover','Contents',3); bullet_list(c,['What is Sentio?','Problem','Audience','Goals','Requirements','System architecture','Component explanations','Emotion adaptation','Stockfish + Prolog','Voice coach + moves','Code + real UI','Benefits, roadmap, conclusion'],120,590,1120,CYAN,24,25); c.showPage()
    slide(c,'What is Sentio?','The project in one slide',4); card(c,110,570,380,300,'Emotion-aware chess','A full-stack chess app that senses the player’s state while the game is running.',CYAN); card(c,530,570,380,300,'Adaptive Stockfish','Emotion changes engine depth, skill level, and ELO automatically.',ORANGE); card(c,950,570,380,300,'Explainable + accessible','Prolog traces the advice; LLM, Burmese voice, and 3D interaction make it easier to use.',GREEN); c.showPage()
    slide(c,'Problem','Why Sentio is needed',5); bullet_list(c,['Fixed difficulty: one setting cannot match changing focus, stress, or confidence.','Beginners give up when every game feels impossible; stronger players stop being challenged.','Feelings are ignored: traditional engines do not notice stress, tilt, or focus.','No encouragement: a frustrated player receives another losing position, not support.','Language barrier: many coaching tools are English-only.'],120,590,1120,RED,23,35); c.showPage()
    slide(c,'Audience','Who Sentio is for',6); card(c,110,575,370,285,'Beginners','Need a manageable challenge, clear explanations, and encouragement after mistakes.',CYAN); card(c,535,575,370,285,'Improving players','Want feedback tied to their position, habits, and changing concentration.',ORANGE); card(c,960,575,370,285,'Local Burmese players','Benefit from Burmese voice moves and coaching instead of an English-only interface.',GREEN); c.showPage()
    slide(c,'Goals','What Sentio must deliver',7); bullet_list(c,['Detect the player’s facial-expression signal in real time from the webcam.','Adapt engine strength automatically to the detected state.','Give natural-language coaching through an LLM.','Give explainable, rule-based advice from a Prolog knowledge base.','Accept Burmese voice input for moves and coaching questions.'],120,590,1120,CYAN,23,45); c.showPage()
    slide(c,'Requirements','What the finished system must support',8); bullet_list(c,['Full legal chess: validation, promotion, undo, PGN export.','Emotion capture: classify the live signal into six game labels.','Strength mapping: convert emotion into depth, skill level, and ELO.','Coach chat: answer position questions in the AI Coach panel.','Voice moves: understand Burmese and English spoken moves.','Live feedback: evaluation bar, opening names, and move hints.'],120,590,1120,ORANGE,22,27); c.showPage()
    architecture(c,9); c.showPage()
    tech = [
      ('Browser APIs + webcam','Capture camera and microphone input locally and provide media streams to the UI.','video frame → face model; audio blob → transcription route',['getUserMedia requests permission and supplies the live stream.','The browser keeps raw camera frames in the client pipeline; only derived emotion data is used by game logic.','Push-to-talk records audio before sending it to transcription.'],CYAN),
      ('Next.js','Full-stack application shell: pages, UI composition, server routes, and deployment boundary.','browser ↔ /api/* route ↔ Python service',['Renders the chess workspace and hosts API routes.','Keeps provider keys and server-only orchestration away from the browser.','Coordinates bot moves, coach requests, transcription, and TTS.'],CYAN),
      ('React','Component model for the interactive chess workspace and live state updates.','hooks + props + state → visible UI',['Owns board selection, emotion state, coach messages, modals, and settings.','Hooks manage camera lifecycle and periodic detection.','State changes redraw only the affected interface areas.'],ORANGE),
      ('TypeScript','Type-safe contract layer joining UI, chess, emotion, and API data.','typed FEN / emotion / API response objects',['Defines EmotionLabel, engine profiles, timeline entries, and request payloads.','Catches invalid states before runtime.','Keeps TypeScript and Prolog mappings aligned.'],CYAN),
      ('Tailwind CSS','Utility styling system for the responsive Sentio interface.','class tokens → layout, color, spacing, responsive states',['Builds the dark workspace, cards, badges, score bars, and responsive panels.','Shared emotion tokens keep calm, focused, and stressed states visually consistent.','Keeps visual changes close to the component that owns them.'],ORANGE),
      ('chess.js','Rules and position model for legal chess operations.','moves + FEN + history → legal game state',['Validates moves before they reach the engine or voice parser.','Tracks turn, castling, promotion, check, and game-over conditions.','Produces FEN for Stockfish, Prolog, and LLM context.'],GREEN),
      ('Python','Backend language for compute-heavy and AI integration services.','FastAPI endpoints → Python orchestration',['Hosts the engine pool, speech-to-text integration, and Prolog bridge.','Separates long-running AI work from the browser render loop.','Returns compact JSON results to the Next.js layer.'],GREEN),
      ('FastAPI + Uvicorn','HTTP service boundary for the Python backend.','JSON request → route → JSON response',['FastAPI validates request shapes and exposes backend endpoints.','Uvicorn runs the ASGI application and handles concurrent requests.','Typical payloads include FEN, emotion, question, audio, and engine settings.'],ORANGE),
      ('Stockfish','Chess search engine that supplies the adaptive opponent and evaluation.','FEN + depth/skill/ELO → best move + evaluation',['A persistent engine pool avoids starting a process for every move.','The selected emotion profile sets UCI_Elo, Skill Level, and depth.','The result returns a best move, score, and principal variation for the UI.'],RED),
      ('SWI-Prolog + pyswip','Explainable rule engine for chess coaching.','FEN facts → rules → traceable advice',['Prolog expresses declarative relations such as threats, king safety, and development.','pyswip bridges Python to the Prolog knowledge base.','The advice explains why a position matters instead of only naming a move.'],GREEN),
      ('Groq LLM','Natural-language coaching layer that turns position context into useful conversation.','FEN + emotion + question + rules → coaching text',['Receives the current position and detected state as structured context.','Adjusts tone: encouragement for frustration, challenge for confidence.','Suggested moves are returned as safe candidates and rechecked before play.'],ORANGE),
      ('Whisper / faster-whisper','Speech-to-text layer for Burmese and English voice interaction.','microphone audio → transcript → parser or coach',['Local faster-whisper is preferred for privacy and lower recurring cost.','A cloud provider can be used as a fallback when local transcription is unavailable.','Move transcripts go to speechParser.ts; questions go to the coach route.'],CYAN),
      ('Three.js','3D rendering layer for the hand-tracked chess arena.','scene + camera + hand input → 3D board interaction',['Renders the optional 3D board and pieces in the browser.','Receives interaction state from React without owning chess legality.','The chess model remains chess.js; Three.js is the visual and spatial layer.'],CYAN),
      ('Face analysis: MediaPipe + face-api fallback','Computer-vision layer that converts facial landmarks or expressions into game labels.','camera frame → blendshapes/expressions → emotion profile',['MediaPipe blendshapes provide valence/arousal signals for calm, focused, stressed, and related states.','face-api remains an explicit fallback using TinyFaceDetector and expression scores.','A short temporal buffer removes one-frame jitter before the label reaches engine adaptation.'],RED),
    ]
    p=10
    for name,role,flow,details,accent in tech:
        tech_slide(c,p,name,role,flow,details,accent); c.showPage(); p+=1
    slide(c,'Emotion adaptation','From face signal to engine strength',p); card(c,110,570,360,290,'1 · Capture','MediaPipe analyzes a live video frame and produces blendshape scores.',CYAN); card(c,540,570,360,290,'2 · Classify','Valence and arousal are mapped to calm, neutral, focused, stressed, frustrated, or confident.',ORANGE); card(c,970,570,360,290,'3 · Adapt','The selected profile changes Stockfish depth, Skill Level, and UCI_Elo.',GREEN); text(c,120,170,'The label is an approximation of visible expression, not a diagnosis of inner emotion.',18,MUTED); c.showPage(); p+=1
    slide(c,'Stockfish + Prolog','Strong moves and explainable reasons',p); card(c,110,570,550,310,'Stockfish engine','Searches the FEN for a strong legal move. The emotion profile controls difficulty so the challenge stays appropriate.',RED); card(c,780,570,550,310,'Prolog logician','Reads the same position and returns traceable rules: hanging pieces, king safety, development, and central control.',GREEN); text(c,120,150,'Stockfish answers “what move is strong?”  ·  Prolog answers “what should the player understand?”',20,WHITE,'Helvetica-Bold'); c.showPage(); p+=1
    slide(c,'Voice coach + moves','Two voice paths, one interface',p); card(c,110,570,550,310,'Voice moves','Record → Whisper transcript → Burmese-aware speech parser → chess.js legality check → play move.',CYAN); card(c,780,570,550,310,'Voice coach','Record → transcription → /api/coach with FEN, emotion, and question → Burmese response → TTS playback.',ORANGE); c.showPage(); p+=1
    slide(c,'Code + real UI','One profile, two implementations',p); text(c,120,585,'TypeScript profile',20,CYAN,'Helvetica-Bold'); text(c,120,540,'stressed: depth 1 · skill 1 · ELO 1320\nneutral: depth 6 · skill 10 · ELO 2000\nconfident: depth 10 · skill 20 · ELO 3190',22,WHITE,'Courier',34); text(c,760,585,'Prolog knowledge',20,GREEN,'Helvetica-Bold'); text(c,760,540,'profile(stressed, 1, 1, 1320).\nprofile(confident, 10, 20, 3190).\nengine_for(Expr, D, S, E) :- ...',22,WHITE,'Courier',34); text(c,120,265,'The same strength mapping is represented imperatively in TypeScript and declaratively in Prolog.',19,MUTED); c.showPage(); p+=1
    slide(c,'Benefits + roadmap','What this enables next',p); card(c,110,575,370,285,'Benefits','Right-sized challenge, motivation, explainable advice, and Burmese accessibility.',GREEN); card(c,535,575,370,285,'Limitations','Expression is only an approximation; lighting, pose, privacy, CPU, and model quality matter.',RED); card(c,960,575,370,285,'Roadmap','Multimodal emotion, better Burmese STT, long-term player profiles, deeper Prolog rules, public deployment.',ORANGE); c.showPage(); p+=1
    slide(c,'Conclusion','One connected system',p); text(c,120,570,'Computer vision senses the current visible signal.\nStockfish adapts difficulty.\nProlog and the LLM explain the position.\nBurmese voice and Three.js expand interaction.',30,WHITE,'Helvetica-Bold',45); text(c,120,290,'Adaptive · Explainable · Multilingual · Playable',26,ORANGE,'Helvetica-Bold'); text(c,120,95,'References: stockfishchess.org · swi-prolog.org · faster-whisper · chess.js · nextjs.org/docs',15,MUTED); c.showPage()
    c.save()

if __name__ == '__main__': build()
