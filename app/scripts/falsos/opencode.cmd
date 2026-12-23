@echo off
rem opencode falso para las pruebas (ver ./opencode)
if "%1"=="--version" echo 2.0.0-falso& exit /b 0
if "%1 %2"=="auth list" echo No authenticated integrations& exit /b 0
if "%1"=="models" echo opencode/big-pickle& exit /b 0
exit /b 1
