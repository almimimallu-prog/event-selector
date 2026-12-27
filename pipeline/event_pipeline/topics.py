"""Temes de «Descobrir»: més concrets que les cinc categories, per agrupar les troballes. La primera regla mana."""

import re
from collections import Counter

# Mateixes claus que web/lib/discover.ts.
_RULES = [
    ("trobades", r"dating|solter|singles|intercanvi d.idiomes|language exchange|jocs de taula|board games?|quiz|karaoke"),
    ("fires", r"\bfir(?:a|es)\b|mercat|festa major|\bfest(?:a|es)\b|festival|carnaval|correfoc|cercavila|pessebre|cavalcada|"
              r"tradici|sardan|castellers?|gegants"),
    ("musica", r"m[uú]sica|concert|jazz|blues|\brock\b|flamenc|òpera|\bcoral\b|orquestra|cantautor|\bdj\b|recital|gospel"),
    ("escena", r"teatre|teatro|dansa|\bcirc\b|m[aà]gia|mon[oò]leg|com[eè]dia|titelles|espectacle|impro\b"),
    ("cinema", r"cinema|pel·l[ií]cula|film|documental|cineclub"),
    ("natura", r"natura|excursi|senderisme|caminada|\bruta\b|muntanya|ocells|parc natural|geologia|astronomia|estels"),
    ("esport", r"\besport|cursa|marxa|\bbtt\b|bicicleta|cicl|ioga|yoga|trail|escalada|nataci|futbol|b[aà]squet"),
    ("gastronomia", r"gastronom|\btast|\bvins?\b|vermut|cervesa|cuina|sopar|dinar|calçot"),
    ("tecnologia", r"tecnolog|\bia\b|intel·ligència artificial|programaci[oó] inform|rob[oò]tica|startup|hackathon|\bdata\b"),
    ("tallers", r"taller|\bcurs(?:et)?\b|workshop|masterclass|manualitats|cer[aà]mica|formaci[oó]"),
    ("art", r"exposici|\bart\b|museu|galeria|fotografia|pintura|escultura|patrimoni|visita guiada|arquitectura"),
    ("xerrades", r"xerrada|conferència|debat|col·loqui|llibre|lectura|literat|poesia|contes|història"),
]
_PATTERNS = [(key, re.compile(pattern, re.I)) for key, pattern in _RULES]
_BY_CATEGORY = {"esport_natura": "esport", "formacio_tech": "tallers", "gastronomia_social": "gastronomia", "dating": "trobades"}


def topic_of(title: str, category: str | None = None, *context: str | None) -> str:
    """El títol mana; si no diu res, les etiquetes i el resum; si tampoc, la categoria."""
    # Al resum i a les etiquetes, «festival» acompanya qualsevol concert: allà les fires van al final.
    fairs_last = sorted(_PATTERNS, key=lambda p: p[0] == "fires")
    for text, patterns in ((title, _PATTERNS), (" ".join(c for c in context if c), fairs_last)):
        for key, pattern in patterns:
            if pattern.search(text):
                return key
    return _BY_CATEGORY.get(category or "", "altres")


def main_topic(topics: list[str]) -> str:
    return Counter(topics).most_common(1)[0][0] if topics else "altres"
