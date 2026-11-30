@echo off
rem Keeps the Cars Finder collector running: restarts it 30 s after any exit.
rem Started by Task Scheduler (see install-task.ps1) or by hand.
setlocal
cd /d "%~dp0..\.."
if not exist logs mkdir logs
rem The collector writes its own rotating log to logs\collector.log;
rem stderr (fatal stack traces only) goes to logs\crash.log.
set LOG_STDOUT=0

:loop
echo %date% %time% starting collector>> logs\crash.log
node --import tsx src\main.ts 2>> logs\crash.log
echo %date% %time% collector exited with code %errorlevel%, restarting in 30 s>> logs\crash.log
rem "timeout" fails without a console (Task Scheduler), ping works everywhere.
ping -n 31 127.0.0.1 > nul
goto loop
