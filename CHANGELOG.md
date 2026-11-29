# Changelog

## Fase 1 · Fundament

- Next.js 16-skelet met Jona design system (tokens, primitives, logo uit actualisatietool).
- Inloggen met e-mail en wachtwoord, verplichte authenticator-app (TOTP), wachtwoord wijzigen.
- Compose met afgeslankte Supabase (db, auth, rest, envoy, studio, meta) en de app.
- Migratierunner en eerste gebruiker bij containerstart.
- Schema v1: organisaties, contactpersonen, rollen, bronnen, runs, jobs, exports, logs.

## Goede doelen uit het ANBI- en CBF-register

- Import van het ANBI-register van de Belastingdienst (wekelijks vernieuwd, CC0): naam, RSIN, plaats, website en ANBI-datum.
- Kerkelijke gemeenten en parochies uit het ANBI-register gaan naar de kerken, met het kerkverband afgeleid uit de naam (RK, GG, GGiN, OGG, baptisten, evangelisch, doopsgezind, remonstrants, oud-katholiek, orthodox, Jehova, overig). NGK- en HHK-regels vullen de gemeente uit de eigen lijst aan (op RSIN of plaats) in plaats van te dubbelen; PKN en CGK, diaconieën, kerkrentmeesters en classes worden overgeslagen.
- Import van het CBF-register: sector, doelgroep, omvangsklasse A–E en status, gekoppeld op RSIN.
- Provincie uit de vestigingsplaats via de CBS-tabel Woonplaatsen in Nederland 2025, met provincieachtervoegsels als "Gld" en "(ov)".
- Filters CBF-erkend, omvangsklasse en sector op Zoeken; kolommen sector, omvang en CBF-status in de export; organisatiepagina toont ANBI- en CBF-gegevens.
- Next.js 16.4.6 (beveiligingsupdate; 16.4.3 stopte de build).
