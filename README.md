# Ganassi — Fontegara (PWA)

Application web installable (PWA) d'exploration des **diminutions de la
*Fontegara* de Silvestro Ganassi** (Venise, 1535) pour la flûte à bec :

- **2825 exemples** indexés (Regole 1-4, Cadences, Exemplii) ;
- **recherche par critères** (règle, type, direction, mouvement, ambitus,
  nombre de notes, tessiture, GFN) — reprise des critères de ganassi.net ;
- **notation** rendue par Verovio (2825 SVG) ;
- **écoute** immédiate (synthèse WebAudio) + **2487 MIDI** appariés depuis
  ganassi.net ;
- fiches détail : motto associé, source MusicXML, correspondances/patrons
  ganassi.net ;
- **fonctionnement hors ligne** (service worker : dataset + notations + MIDI
  mis en cache).

**En ligne :** https://marius-duvillard.github.io/ganassi_app/

## Installer sur Android / iPhone

- **Android** : ouvrir l'URL dans Chrome → menu ⋮ → « Installer l'application »
  (ou bouton « Installer » dans l'app). Via WebToApp/Median/Bubblewrap (TWA) :
  l'URL HTTPS ci-dessus suffit, le manifest est complet (icônes, thème,
  standalone).
- **iPhone/iPad** : Safari → Partager → « Sur l'écran d'accueil ».

## Structure

```
app/                              # site pré-buildé, commité (servé tel quel)
  index.html  app.js  style.css
  manifest.webmanifest  sw.js
  icons/                          # icônes PWA (192/512 + maskable)
  data/dataset.json               # corpus unifié (1.7 Mo)
  notation/*.svg                  # 2825 rendus Verovio
  midi/r<R>/n<NNNN>.mid           # 2487 MIDI (ganassi.net)
.github/workflows/deploy.yml      # Pages + release sur tag v*
```

## Déploiement

GitHub Pages avec **GitHub Actions** comme source (comme galoubet_app) :

- déploiement automatique sur **tag `v*`** (ex. `v1.0.0`) — avec release
  GitHub + `app.zip` ;
- ou déclenchement manuel : Actions → « GitHub Pages & Release » → Run workflow.

## Mise à jour

Le site est buildé dans le dépôt `ganassi_generator` (corpus local non publié) :

```bash
# dans ganassi_generator
python3 ganassi_pwa/build_dataset.py (dépôt ganassi_generator)            # dataset + notations + MIDI + icônes
rsync -a --delete ganassi_pwa/app/ ~/Documents/PERSO/ganassi_app/app/
# dans ganassi_app
git add -A && git commit -m "feat: ..." && git tag v1.x.y && git push && git push --tags
```

## Crédits et données

- Projet original et idée du moteur de recherche : William Dongois
  (HES-SO / HEM Genève) — [ganassi.net](https://ganassi.net), extraction
  polie (~1 req/s) du 2026-12-25.
- Corpus musical : alignement MusicXML de Vicente Parrilla, *Fontegara*
  (Venise, 1535 ; domaine public) —
  [itch.io](https://vicenteparrilla.itch.io/fontegara-xml) /
  [fontegara.com](https://fontegara.com/projects/numbering-ganassis-works).
- Rendu de notation : [Verovio](https://verovio.org) (licence AGPL — rendu
  statique SVG uniquement).
- Ce dépôt : artefacts de build du projet `ganassi_generator`.
