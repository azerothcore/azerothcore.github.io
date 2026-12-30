# Module info

- Name: AntiTabani
- Author: ArcarosDev
- Module AntiTabani:
    + Repository: https://github.com/ArcarosDev/mod-AntiTabani
    + Download: https://github.com/ArcarosDev/mod-AntiTabani/archive/refs/heads/main.zip
- License: GPL-2.0-or-later

# Module integration

- AzerothCore hash/commit compliance: f9fdf87d5bb24a6c4b268235f7928f9702b991bb
- Includes configuration (.conf)?: Yes, copied by user
- Includes SQL patches?: Yes, optional manual import into the Characters database for audit mode
- CMake hooks used:
    + None
- Core hooks used:
    + WorldScript: OnAfterConfigLoad, OnUpdate
    + UnitScript: OnDamage
    + PlayerScript: OnPlayerPVPKill, OnPlayerCanJoinInArenaQueue, OnPlayerCanJoinInBattlegroundQueue
    + AllBattlegroundScript: OnBattlegroundEnd
    + CommandScript: GetCommands (.tabani)

# Description

AntiTabani is an AzerothCore module for scheduling Battleground and Arena queues and detecting repeated one-sided PvP kills. It supports optional warnings, kicks, temporary account bans, audit SQL, and PvP penalties.
