from io import BytesIO
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.lib import colors

SOURCE = Path('/Users/yuza/Downloads/CS.pdf')
OUT = Path('/Users/yuza/chess-agent-v2/output/pdf/CS_extended_original_theme.pdf')
TMP = Path('/Users/yuza/chess-agent-v2/tmp/pdfs/cs-theme')
W, H = 1440, 810

BG_LEFT = (49, 54, 60)
BG_RIGHT = (71, 67, 70)
CARD = colors.HexColor('#3d424a')
CARD_BORDER = colors.HexColor('#626a74')
WHITE = colors.HexColor('#f5f2ec')
MUTED = colors.HexColor('#d7d5d0')
ORANGE = colors.HexColor('#ff873b')
YELLOW = colors.HexColor('#ffc24c')
CORAL = colors.HexColor('#fb7059')
BLUE = colors.HexColor('#91a9ca')
TEAL = colors.HexColor('#0797a6')


def extract_font(reader, page_index, key, filename):
    font = reader.pages[page_index]['/Resources']['/Font'][key].get_object()
    descriptor = font['/DescendantFonts'][0].get_object()['/FontDescriptor'].get_object()
    stream = descriptor.get('/FontFile2') or descriptor.get('/FontFile3') or descriptor.get('/FontFile')
    path = TMP / filename
    path.write_bytes(stream.get_object().get_data())
    return path


def register_fonts(reader):
    # Canva embeds page-specific font subsets whose character maps cannot be
    # reused for arbitrary new text. Use the installed full Microsoft fonts;
    # these are the same Calibri/Cambria families named by the source PDF.
    font_dir = Path('/Applications/Microsoft Outlook.app/Contents/Resources/DFonts')
    regular = font_dir / 'Calibri.ttf'
    bold = font_dir / 'Calibrib.ttf'
    heading = font_dir / 'Cambriab.ttf'
    italic = font_dir / 'Calibriz.ttf'
    pdfmetrics.registerFont(TTFont('ThemeBody', str(regular)))
    pdfmetrics.registerFont(TTFont('ThemeBold', str(bold)))
    pdfmetrics.registerFont(TTFont('ThemeHeading', str(heading)))
    pdfmetrics.registerFont(TTFont('ThemeItalic', str(italic)))


def gradient(c):
    steps = 180
    for i in range(steps):
        t = i / (steps - 1)
        r = (BG_LEFT[0] * (1-t) + BG_RIGHT[0] * t) / 255
        g = (BG_LEFT[1] * (1-t) + BG_RIGHT[1] * t) / 255
        b = (BG_LEFT[2] * (1-t) + BG_RIGHT[2] * t) / 255
        c.setFillColorRGB(r, g, b)
        x = W * i / steps
        c.rect(x, 0, W/steps + 1, H, fill=1, stroke=0)
    c.saveState()
    c.setFillAlpha(0.06)
    c.setFillColor(colors.HexColor('#e47d54'))
    c.circle(1300, 770, 310, fill=1, stroke=0)
    c.circle(50, -20, 250, fill=1, stroke=0)
    c.restoreState()
    c.saveState()
    c.setFillAlpha(0.035)
    c.setFillColor(colors.white)
    for row in range(2):
        for col in range(7):
            if (row + col) % 2 == 0:
                c.rect(960 + col*80, row*80, 80, 80, fill=1, stroke=0)
    c.restoreState()


def draw_logo(c):
    c.saveState()
    c.translate(1365, 728)
    c.rotate(45)
    c.setFillColor(TEAL)
    c.rect(-42, -42, 84, 84, fill=1, stroke=0)
    c.setStrokeColor(colors.HexColor('#086d78')); c.setLineWidth(3)
    c.rect(-34, -34, 68, 68, fill=0, stroke=1)
    c.restoreState()
    c.setFillColor(WHITE); c.setFont('ThemeHeading', 41)
    c.drawCentredString(1365, 716, 'UiT')


def wrap(text, font, size, width):
    words = text.split()
    lines, current = [], ''
    for word in words:
        attempt = (current + ' ' + word).strip()
        if pdfmetrics.stringWidth(attempt, font, size) <= width:
            current = attempt
        else:
            if current: lines.append(current)
            current = word
    if current: lines.append(current)
    return lines


def draw_text(c, x, y, value, font='ThemeBody', size=17, color=WHITE, width=None, leading=None):
    leading = leading or size * 1.28
    c.setFillColor(color); c.setFont(font, size)
    for paragraph in value.split('\n'):
        lines = wrap(paragraph, font, size, width) if width else [paragraph]
        for line in lines:
            c.drawString(x, y, line)
            y -= leading
    return y


def base(c, title, subtitle, number):
    gradient(c); draw_logo(c)
    draw_text(c, 66, 708, title, 'ThemeHeading', 43, WHITE)
    draw_text(c, 67, 666, subtitle, 'ThemeBold', 19, WHITE)
    draw_text(c, 66, 34, 'SENTIO', 'ThemeBold', 11, WHITE)
    c.setFont('ThemeBold', 18); c.setFillColor(WHITE)
    c.drawCentredString(W/2, 34, 'CST-4104 (Artificial Intelligence)')
    draw_text(c, 1365, 34, str(number), 'ThemeBold', 13, YELLOW)


def card(c, x, y, w, h, title, body, accent=ORANGE, index=None):
    c.setFillColor(CARD); c.setStrokeColor(CARD_BORDER); c.setLineWidth(1.4)
    c.roundRect(x, y-h, w, h, 12, fill=1, stroke=1)
    c.setFillColor(accent); c.circle(x+52, y-52, 26, fill=1, stroke=0)
    if index is not None:
        c.setFillColor(colors.HexColor('#20272d')); c.setFont('ThemeBold', 17)
        c.drawCentredString(x+52, y-58, str(index))
    draw_text(c, x+95, y-44, title, 'ThemeBold', 20, WHITE, w-120)
    draw_text(c, x+95, y-105, body, 'ThemeBody', 16.5, WHITE, w-125, 23)


def three_cards(c, items):
    xs = [67, 515, 963]
    for x, item in zip(xs, items):
        card(c, x, 598, 410, 335, *item)


def tech_slide(c, number, title, summary, used, flow, why, accent=ORANGE):
    base(c, title, 'System Architecture - component explanation', number)
    card(c, 67, 610, 620, 300, 'What it is', summary, accent)
    card(c, 753, 610, 620, 300, 'How Sentio uses it', used, BLUE)
    c.setFillColor(CARD); c.setStrokeColor(CARD_BORDER)
    c.roundRect(67, 260, 1306, 84, 12, fill=1, stroke=1)
    draw_text(c, 95, 229, 'DATA FLOW', 'ThemeBold', 13, accent)
    draw_text(c, 220, 229, flow, 'ThemeBody', 16, WHITE, 1110)
    c.setFillColor(YELLOW); c.roundRect(67, 148, 1306, 66, 10, fill=1, stroke=0)
    draw_text(c, 94, 112, 'WHY IT MATTERS', 'ThemeBold', 13, colors.HexColor('#293038'))
    draw_text(c, 245, 112, why, 'ThemeBold', 16, colors.HexColor('#293038'), 1090)


TECH = [
('Next.js', 'The full-stack web framework that provides the application shell, routing, server rendering, and server-side API handlers.', 'It renders the Sentio interface and owns /api/bot-move, /api/coach, /api/transcribe, and /api/tts. Server-only code protects provider credentials and coordinates requests to Python or cloud services.', 'Browser action -> Next.js route -> Python backend or provider -> typed JSON response', 'One framework connects the interactive frontend with secure server orchestration.', ORANGE),
('React', 'The component and state model used to build interactive interfaces that update without reloading the page.', 'React components render the chessboard, coach, emotion monitor, training panels, and 3D workspace. Hooks manage game state, camera lifecycle, voice recording, and asynchronous responses.', 'User input -> React event -> hook/state update -> affected components re-render', 'The board, camera label, coach messages, and controls remain synchronized in real time.', BLUE),
('TypeScript', 'JavaScript with static types for safer contracts between components, game logic, and APIs.', 'Types define emotion labels, engine profiles, timeline entries, moves, FEN payloads, and API responses. The compiler catches missing fields and invalid states before deployment.', 'Typed UI state <-> typed route payload <-> validated backend response', 'Shared types reduce integration mistakes across a system with many AI components.', CORAL),
('Tailwind CSS', 'A utility-first styling framework used to compose layout, spacing, typography, colors, and responsive behavior.', 'Sentio uses utilities for the workspace shell, cards, tabs, emotion badges, evaluation bars, dialogs, and mobile layouts. Shared tokens keep each emotion visually consistent.', 'Component markup + utility classes -> generated CSS -> responsive interface', 'It keeps the design consistent while allowing each React component to own its presentation.', YELLOW),
('chess.js', 'A rules engine that represents a chess game and enforces legal play.', 'It validates click and voice moves, handles check, castling, promotion, repetition, and game-over states, records history, and creates FEN for Stockfish, Prolog, and the coach.', 'Player/voice move -> chess.js legality check -> updated FEN/history -> AI services', 'Every AI suggestion must still pass deterministic chess rules before it can affect the game.', ORANGE),
('Browser Media APIs', 'Native browser capabilities for requesting camera and microphone permission and receiving live media streams.', 'getUserMedia attaches the webcam stream to the video element. Audio recording captures push-to-talk clips for transcription. Cleanup stops tracks when the workspace is hidden.', 'Camera frames -> emotion detector; microphone audio -> /api/transcribe', 'These APIs connect real human signals to Sentio while keeping capture under browser permission control.', BLUE),
('MediaPipe Face Landmarker', 'A browser computer-vision model that extracts facial landmarks and detailed blendshape scores.', 'Sentio converts mouth, brow, eye, and jaw blendshapes into valence and arousal, then scores six game labels: calm, neutral, focused, stressed, frustrated, and confident.', 'Webcam frame -> landmarks/blendshapes -> valence-arousal scores -> smoothed label', 'Detailed facial features separate low-arousal and high-arousal states better than a simple expression argmax.', TEAL),
('face-api.js fallback', 'A lightweight browser model combining TinyFaceDetector, facial landmarks, and seven expression probabilities.', 'If the blendshape path is unavailable, Sentio loads local face-api weights, consumes the complete expression distribution, and maps it into the same six game emotion labels.', 'Video frame -> face box + landmarks + expression scores -> classifier -> label', 'The fallback preserves webcam emotion adaptation on devices where the preferred model cannot run.', CORAL),
('Python', 'The backend language used for engine processes, speech models, and Prolog integration.', 'Python coordinates the Stockfish pool, local faster-whisper model, SWI-Prolog bridge, and FastAPI endpoints. Heavy tasks stay outside the browser render loop.', 'Next.js JSON/audio request -> Python service -> engine/model/rules -> response', 'Python provides mature libraries for chess engines, speech inference, and symbolic AI.', YELLOW),
('FastAPI + Uvicorn', 'FastAPI defines typed HTTP endpoints; Uvicorn runs that ASGI application and serves concurrent requests.', 'The backend accepts FEN, emotion settings, audio, and TTS input. It validates data, acquires the required model or engine resource, and returns JSON or audio.', 'HTTP request -> FastAPI validation -> Python handler -> Uvicorn response', 'A clear service boundary lets the web application call local AI resources reliably.', TEAL),
('Stockfish', 'A high-strength UCI chess engine that searches positions and evaluates candidate moves.', 'A persistent process pool avoids startup cost. For each turn, Sentio applies the emotion profile to UCI_Elo, Skill Level, and search depth, then requests the best legal move.', 'FEN + emotion profile -> configured Stockfish instance -> best move/evaluation/PV', 'The same engine can be supportive or highly challenging without replacing the chess logic.', CORAL),
('SWI-Prolog + pyswip', 'SWI-Prolog runs declarative rules; pyswip lets Python assert position facts and query those rules.', 'The Logician analyzes threats, hanging pieces, king safety, development, and central control. It returns prioritized, traceable advice linked to the current position.', 'FEN -> Python chess facts -> Prolog rules -> explanation + priority -> UI', 'Symbolic rules make coaching inspectable: the system can show why advice was produced.', TEAL),
('Groq LLM', 'A cloud inference provider used for fast natural-language coaching with the configured language model.', 'The coach route sends current FEN, emotion, question, Stockfish context, and structured constraints. The response adapts its tone and can include suggested moves for legal rechecking.', 'Position context + question -> Groq model -> coaching text -> safe UI actions', 'It turns engine and rule evidence into conversational explanations in the player’s preferred language.', ORANGE),
('Whisper + faster-whisper', 'Whisper is the speech-recognition model family; faster-whisper runs compatible models efficiently through CTranslate2.', 'Local faster-whisper handles Burmese speech when the converted model is installed. Cloud transcription providers can act as fallback. Move transcripts go to the parser; questions go to the coach.', 'Recorded audio -> transcription -> Burmese normalization -> move parser or coach', 'Voice input reduces the English and keyboard barriers for local players.', BLUE),
('Three.js + React Three Fiber', 'Three.js provides browser 3D rendering; React Three Fiber integrates the scene graph with React state.', 'Sentio renders the optional 3D chess arena, cameras, lighting, pieces, and interaction feedback. The 3D layer reflects game state but chess.js remains the legal source of truth.', 'React game state -> 3D scene/pieces -> hand or pointer interaction -> legal move check', 'The visual interaction layer can evolve without duplicating or weakening chess rules.', YELLOW),
('HTTP, JSON, and API routes', 'These are the integration contracts connecting the browser, Next.js server, Python backend, and cloud providers.', 'JSON carries FEN, emotion, legal move context, model settings, and diagnostics. Multipart requests carry audio. Routes normalize errors and keep secrets off the client.', 'Browser <-> Next.js /api/* <-> FastAPI/cloud service <-> normalized response', 'Explicit boundaries make each AI layer replaceable, testable, and easier to debug.', CORAL),
]


def extension_pdf():
    reader = PdfReader(str(SOURCE)); register_fonts(reader)
    stream = BytesIO(); c = canvas.Canvas(stream, pagesize=(W,H))
    n = 19
    base(c, 'Problem', 'Why Sentio is needed', n)
    three_cards(c, [
        ('Fixed experience', 'A single difficulty cannot match changing concentration, stress, confidence, or skill.', CORAL, 1),
        ('Limited support', 'Traditional engines punish mistakes but do not encourage a frustrated beginner or explain the reason.', ORANGE, 2),
        ('Access barriers', 'English-only interfaces and keyboard-first interaction exclude many local Burmese players.', YELLOW, 3),
    ]); c.showPage(); n += 1
    base(c, 'Audience', 'Who Sentio is designed for', n)
    three_cards(c, [
        ('Beginners', 'Players who need manageable opposition, clear feedback, and encouragement after difficult positions.', ORANGE, 1),
        ('Improving players', 'Learners who want challenge to follow their focus and position, with reasons they can study.', BLUE, 2),
        ('Burmese users', 'Local players who benefit from Burmese voice moves, spoken questions, and coaching responses.', YELLOW, 3),
    ]); c.showPage(); n += 1
    base(c, 'Goals', 'What Sentio aims to achieve', n)
    three_cards(c, [
        ('Adaptive play', 'Estimate the visible player state and adjust Stockfish strength while the game is running.', CORAL, 1),
        ('Explainable learning', 'Combine engine search, Prolog rules, and natural language so advice includes reasons.', ORANGE, 2),
        ('Accessible interaction', 'Support Burmese speech, voice coaching, and an optional hand-tracked 3D board.', BLUE, 3),
    ]); c.showPage(); n += 1
    base(c, 'Requirements', 'Capabilities the system must deliver', n)
    three_cards(c, [
        ('Game requirements', 'Legal moves, promotion, undo, PGN export, evaluation, openings, hints, and stable engine play.', ORANGE, 1),
        ('AI requirements', 'Six emotion labels, adaptive profiles, Stockfish search, Prolog reasoning, and LLM coaching.', CORAL, 2),
        ('Interaction requirements', 'Webcam capture, Burmese and English voice moves, speech transcription, TTS, and 3D control.', BLUE, 3),
    ]); c.showPage(); n += 1
    base(c, 'System Architecture', 'Expanded component map', n)
    rows = [
        ('BROWSER', 'React - TypeScript - Tailwind - chess.js - Media APIs - MediaPipe/face-api - Three.js', ORANGE),
        ('NEXT.JS', 'App Router - /api/bot-move - /api/coach - /api/transcribe - /api/tts', BLUE),
        ('PYTHON', 'FastAPI - Uvicorn - Stockfish pool - faster-whisper - pyswip', YELLOW),
        ('AI SERVICES', 'Stockfish search - SWI-Prolog rules - Groq LLM - cloud speech fallbacks', CORAL),
    ]
    y = 605
    for i,(name,body,accent) in enumerate(rows,1):
        card(c, 67, y, 1306, 105, name, body, accent, i); y -= 128
    c.showPage(); n += 1
    for title, summary, used, flow, why, accent in TECH:
        tech_slide(c, n, title, summary, used, flow, why, accent); c.showPage(); n += 1
    base(c, 'End-to-End Data Flow', 'How the components cooperate during play', n)
    steps = [
        ('1', 'SENSE', 'Webcam and move timing create emotion evidence.'),
        ('2', 'DECIDE', 'Classifier and telemetry select a stable game label.'),
        ('3', 'ADAPT', 'The label chooses Stockfish depth, skill, and ELO.'),
        ('4', 'REASON', 'Prolog derives traceable positional advice.'),
        ('5', 'EXPLAIN', 'Groq turns evidence into natural coaching.'),
        ('6', 'INTERACT', 'React presents board, voice, feedback, and 3D controls.'),
    ]
    y=610
    for i,(idx,name,body) in enumerate(steps):
        x=67+(i%3)*448; yy=y-(i//3)*245
        card(c,x,yy,410,190,name,body,[ORANGE,BLUE,CORAL,YELLOW,TEAL,ORANGE][i],idx)
    c.showPage(); c.save(); stream.seek(0)
    return PdfReader(stream)


def build():
    original = PdfReader(str(SOURCE))
    added = extension_pdf()
    writer = PdfWriter()
    for page in original.pages: writer.add_page(page)
    for page in added.pages: writer.add_page(page)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open('wb') as fh: writer.write(fh)
    print(f'{OUT} pages={len(writer.pages)} original={len(original.pages)} added={len(added.pages)}')


if __name__ == '__main__':
    build()
