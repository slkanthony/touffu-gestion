"""Construit les icônes de l'appli (onglet, écran d'accueil, notifications) à partir du logo Touffu.
Source : icons/logo-touffu.png (les trois loups + « Touffu », trait sur fond transparent, repris du site touffu-shop.com).
Lancer depuis touffu-gestion :  python outils/icones-app.py   (demande Pillow : pip install pillow)."""
from PIL import Image, ImageDraw, ImageFilter, ImageChops
import os
ICI = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
NUIT_HAUT, NUIT_BAS = (31, 78, 96), (19, 51, 64)   # dégradé nuit (#133340 en bas)
BEIGE = (242, 230, 216)                            # #f2e6d8

masque = Image.open(os.path.join(ICI, "logo-touffu.png")).getchannel("A")

def trait(m, epaisseur):
    """Épaissit le trait fin du logo pour qu'il reste lisible une fois réduit."""
    return m.filter(ImageFilter.MaxFilter(epaisseur)) if epaisseur > 1 else m

def fond(taille, arrondi):
    g = Image.new("RGB", (1, 2)); g.putpixel((0, 0), NUIT_HAUT); g.putpixel((0, 1), NUIT_BAS)
    img = g.resize((taille, taille), Image.BILINEAR).convert("RGBA")
    if arrondi:
        coins = Image.new("L", (taille * 4, taille * 4), 0)
        ImageDraw.Draw(coins).rounded_rectangle((0, 0, taille * 4 - 1, taille * 4 - 1), radius=int(taille * 4 * arrondi), fill=255)
        img.putalpha(coins.resize((taille, taille), Image.LANCZOS))
    return img

def poser(img, m, largeur, couleur, dy=0):
    """Pose le logo (masque m) centré, sur `largeur` px, dans la couleur donnée."""
    h = round(m.height * largeur / m.width)
    m = m.resize((largeur, h), Image.LANCZOS)
    calque = Image.new("RGBA", m.size, couleur + (255,)); calque.putalpha(m)
    img.alpha_composite(calque, ((img.width - largeur) // 2, (img.height - h) // 2 + dy))
    return img

def icone(taille, arrondi, part, ep):
    return poser(fond(taille, arrondi), trait(masque, ep), round(taille * part), BEIGE, dy=round(taille * 0.01))

icone(512, 0.22, 0.80, 1).save(os.path.join(ICI, "icone-512.png"))
icone(192, 0.22, 0.82, 3).save(os.path.join(ICI, "icone-192.png"))
icone(512, 0, 0.62, 3).convert("RGB").save(os.path.join(ICI, "icone-maskable-512.png"))   # zone sûre Android : cercle de 80 %

# Badge (petite icône de la barre d'état Android) : seule la silhouette compte, en blanc sur transparent.
# La tête du loup du milieu seule, trait épaissi : les trois loups seraient illisibles à 24 px.
w, h = masque.size
loup = trait(masque, 5).crop((int(w * 0.30), 0, int(w * 0.70), int(h * 0.64)))
badge = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
cote = 88
loup = loup.resize((round(loup.width * cote / loup.height), cote), Image.LANCZOS)
blanc = Image.new("RGBA", loup.size, (255, 255, 255, 255)); blanc.putalpha(loup)
badge.alpha_composite(blanc, ((96 - loup.width) // 2, (96 - cote) // 2))
badge.save(os.path.join(ICI, "badge-96.png"))
print("icônes écrites dans", os.path.normpath(ICI))
