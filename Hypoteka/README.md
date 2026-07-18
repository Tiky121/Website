# Hypotéka 360

Hypotéka 360 je samostatná slovenská hypotekárna a finančná kalkulačka pre ľudí, ktorí zvažujú kúpu bytu, domu, novostavby alebo pozemku s výstavbou. Spája výpočet hypotéky, regulačné ukazovatele, reálny rodinný rozpočet, stresové testy a porovnanie alternatív v jednom responzívnom rozhraní.

## Spustenie

Nie je potrebný build, balíčkovací systém ani server. Otvorte `index.html` v modernom prehliadači. Všetky skripty, štýly a grafy fungujú lokálne bez externých závislostí.

Ak chcete stránku obsluhovať cez lokálny HTTP server, môžete v koreňovom priečinku použiť napríklad:

```powershell
python -m http.server 8000
```

Potom otvorte `http://localhost:8000`.

## Štruktúra

```text
index.html                 kompletné používateľské rozhranie
assets/logo.svg            lokálne vektorové logo
css/variables.css          dizajnové tokeny a svetlá/tmavá téma
css/components.css         ovládacie prvky, karty, modály a stavy
css/layout.css             rozloženie, grafy, tabuľky a tlač
css/responsive.css         tabletové a mobilné breakpointy
js/config.js               NBS_RULES, prahy, limity a demo údaje
js/calculations.js         čisté testovateľné finančné funkcie
js/validation.js           validácia formulára a JSON importu
js/storage.js              localStorage a bezpečné klonovanie stavu
js/charts.js               responzívne Canvas grafy s tooltipmi
js/app.js                  stav, udalosti, renderovanie a exporty
tests/calculations.test.html  testy bez externej knižnice
```

## Implementované výpočty

- štandardná anuitná splátka vrátane nulovej sadzby,
- mesačný aj ročný amortizačný plán, istina, úrok a zostatok,
- LTV zo sumy úveru a bankou uznanej hodnoty,
- DTI pre jedného alebo dvoch žiadateľov s vekovým limitom,
- životné minimum a DSTI so splátkou po úrokovom šoku,
- regulačné, odporúčané a komfortné minimum príjmu,
- celkové náklady na bývanie a mesačný cash-flow domácnosti,
- finančná rezerva v mesiacoch výdavkov,
- refixácia a nová splátka po skončení fixácie,
- jednorazové, mesačné a ročné mimoriadne splátky,
- osem automatických stresových scenárov,
- transparentné interné finančné skóre 0 až 100.

Výsledky sa zaokrúhľujú až pri zobrazení. Interné výpočty používajú plnú presnosť JavaScriptu.

## Aktualizácia regulačných pravidiel

Všetky regulačné hodnoty sú v objekte `NBS_RULES` v `js/config.js`. Každá skupina obsahuje hodnotu alebo tabuľku, dátum platnosti, stručný popis a označenie štandardu alebo výnimky. Pri aktualizácii zmeňte iba konfiguračné hodnoty a `lastUpdated`; výpočtové funkcie ich čítajú centrálne.

Profil obsahuje životné minimum platné od 1. júla 2026 podľa zadania aplikácie. Hodnoty a zjednodušenia je potrebné pred produkčným finančným použitím pravidelne overovať voči aktuálnym oficiálnym zdrojom.

## Ukladanie, scenáre a exporty

Posledný výpočet, pomenované scenáre a zvolená téma sa ukladajú lokálne v prehliadači. Aplikácia neposiela dáta na server. Scenáre možno načítať, odstrániť a porovnať v tabuľke; najlepší číselný výsledok každého riadka sa zvýrazní.

K dispozícii je export a import vstupov vo formáte JSON, export splátkového kalendára do CSV, zdieľateľný odkaz so základnými necitlivými parametrami a tlačový report cez `window.print()`.

## Testovanie

Otvorte `tests/calculations.test.html`. Stránka spustí testy anuity, nulového úroku, LTV, DTI pre jedného a dvoch žiadateľov, životného minima, DSTI, stresovej sadzby, amortizácie, refixácie, mimoriadnych splátok a neplatných vstupov. Desatinné výsledky sa porovnávajú s toleranciou.

## Známe obmedzenia

- Posúdenie je informatívne a nenahrádza individuálne pravidlá konkrétnej banky.
- Percento uznaného vedľajšieho príjmu zadáva používateľ; aplikácia nevymýšľa pravidlá bánk.
- DTI priraďuje vekový limit k príjmu každého žiadateľa a kapacity sčíta; špecifické regulačné výnimky neposudzuje.
- Časť nečerpaných revolvingových limitov a ich mesačná splátka sú konfiguračné orientačné predpoklady.
- Odhad prevádzkových nákladov podľa typu a rozlohy nie je trhovou cenou ani garanciou.
- Canvas grafy majú textové alternatívy, export obrázkov grafov nie je súčasťou projektu.

## Upozornenie

Výsledky nepredstavujú ponuku, finančné poradenstvo ani garanciu schválenia úveru. Uznanie príjmu, ocenenie nehnuteľnosti, sadzba a výnimky vždy závisia od banky.
