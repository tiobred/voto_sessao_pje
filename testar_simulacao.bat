@echo off
chcp 65001 > nul
title Teste Simulação PJe - Servidor Local
echo ========================================================
echo   SIMULAÇÃO DO PJE PLENÁRIO VIRTUAL (TESTE LOCAL)
echo ========================================================
echo.
echo Iniciando servidor em http://localhost:8080/test_pje_simulacao.html ...
echo Abra este link no Google Chrome onde a extensão foi carregada!
echo.
start http://localhost:8080/test_pje_simulacao.html
python -m http.server 8080 --directory extensao_chrome
pause
