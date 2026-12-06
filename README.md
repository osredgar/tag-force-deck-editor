# Editor de decks — Yu-Gi-Oh! GX Tag Force 1

Editor web local para o Tag Force 1 US (`ULUS10136`). Mantém o catálogo, os filtros e a estrutura de edição do projeto anterior, mas lê os dados próprios do primeiro Tag Force. O catálogo vem de `CARDINFO_ENG.EHP`; as propriedades usam os campos e offsets específicos de TF1 e as descrições são texto UTF-16. As linhas mostram ID, tipo, categoria, atributo, raça, nível, ATK e DEF quando disponíveis.

O editor lê as receitas nomeadas embutidas no `BOOT.BIN` e os decks `.ydc` de `RECIPE_NPC.EHP`, cujas seções são Principal, Extra/Fusion e Side. As receitas no `BOOT.BIN` usam a ordem Principal, Fusion, Side; o `DATA0` do save usa Principal, Side, Fusion, e cada origem é mapeada separadamente. A ISO fornece 351 receitas e 25 decks NPC, organizados nos grupos **Receitas do jogo** e **Decks NPC**. O formato disponível não associa com segurança cada receita a um duelista específico; por isso a ferramenta não inventa essa relação. Um ID presente em um deck mas ausente do catálogo é mantido como ID interno e avisado após a importação.

Também é possível importar decks `.ydk`, editar as seções, filtrar e ordenar cartas por ATK/DEF e criar uma lista personalizada de banidas/limitadas. As buscas por nome/código e texto do efeito ficam na barra retrátil **Filtros**, junto dos filtros de atributos. Arraste cartas do catálogo para Principal, Fusion ou Side: Fusões só podem ir para Fusion ou Side; as demais cartas vão para Principal ou Side. O botão **+** mantém a inserção automática: Fusões em Fusion e outras cartas em Principal. Materiais e cartas Ritual vinculadas explicitamente na descrição são adicionados ao Deck Principal em cadeia quando há espaço, respeitando os limites configurados. O filtro **Categoria** mostra os subtipos disponíveis para o tipo de carta selecionado.

## Executar

1. Execute `iniciar-editor.ps1` nesta pasta (ou `powershell -ExecutionPolicy Bypass -File .\iniciar-editor.ps1`).
2. O script inicia o servidor e abre o editor no navegador. Mantenha a janela do PowerShell aberta; pressione `Ctrl+C` nela para encerrar o servidor.

Como alternativa, execute `npm start` nesta pasta e acesse `http://127.0.0.1:4173`.

## Carregar dados e editar decks

1. Clique em **Importar ISO Tag Force 1** e selecione a ISO US `ULUS10136`.
2. Opcionalmente, importe uma pasta de decks YDK. O nome da pasta é usado como grupo e o nome do arquivo como nome do deck.
3. Na lista de receitas do jogo, dê duplo clique em uma receita para renomeá-la durante a sessão. Com uma banlist selecionada, os avisos mostram o nome e o ID das cartas fora do limite; **Remover cópias acima do limite** corrige o deck selecionado e **Corrigir todos os decks** aplica a correção a todos os decks carregados. Ambos removem o excedente e preservam primeiro as cópias do Deck Principal. Depois, edite o deck e exporte-o como `.ydk`.

As receitas originais usam IDs internos. O editor associa esses IDs ao código YDK quando disponível; cartas sem esse código permanecem editáveis, mas precisam ser substituídas antes da exportação YDK.

## Editar o save do jogador

1. Faça uma cópia de segurança da pasta do save `ULUS101360001`.
2. Feche o PPSSPP. Nesta instalação, abra `D:\Emuladores\PPSSPP\memstick\PSP\SYSTEM\ppsspp.ini` e, na seção `[SystemParam]`, altere `EncryptSave = True` para `EncryptSave = False`. Esta opção não aparece no menu padrão.
3. Reabra o PPSSPP, carregue o Tag Force 1 e salve pelo menu do jogo. O editor não descriptografa `DATA0`; com `EncryptSave = False`, o PPSSPP grava o save sem criptografia.
4. Importe o ISO e depois selecione a pasta `ULUS101360001` em **Importar pasta do save (DATA0 + DLC)**. O editor lê o `DATA0` descriptografado, identifica cartas DLC nos arquivos `.YGC`, carrega decks `.YGR` e disponibiliza os arquivos `.YGL` no seletor **Banlist ativa**.
5. O editor carrega o deck ativo e as receitas nomeadas no menu **Load Recipe > User Recipe**. Os decks YGR aparecem como receitas DLC; as cartas YGC são associadas ao catálogo do ISO pelo nome em inglês e marcadas como DLC. O ISO também fornece a lista embutida **Game Original**. Em **Banlist ativa**, **Default Settings** aplica zero restrições no editor; **Lista ativa do DATA0** restaura a lista do save. Também é possível escolher um YGL ou criar/editar uma lista personalizada. A equivalência de **Default Settings** com a opção interna do jogo não foi confirmada.
6. Selecione o deck ativo ou uma receita User Recipe para editar. **Baixar DATA0 editado** grava o deck ativo e as alterações feitas nas receitas User Recipe, mantendo os demais dados e nomes. Um YGL selecionado ou uma lista personalizada aplica seus limites ao DATA0 exportado.
7. Use **Baixar YGL do jogo** para criar um arquivo de lista carregável, com nome novo `YGTFxxx.YGL` para não sobrescrever os existentes. Também é possível exportar deck inválido quando uma lista personalizada foi carregada, para que a lista possa ser aplicada.
8. Feche o jogo e substitua manualmente o `DATA0` pelo arquivo baixado. Se também quiser a lista disponível no menu do jogo, copie o YGL exportado para a pasta do save. Mantenha o backup até confirmar que o jogo carrega corretamente.

O formato de save validado no código é o `DATA0` US descriptografado de 65.536 bytes, versão `0x10002`, com o deck em `0x4820`. No Tag Force 1, a estrutura do save armazena as seções na ordem Principal, Side e Fusion; o editor apresenta e exporta as seções Extra/Fusion e Side corretamente. O editor não modifica os arquivos originais: os arquivos YGL e DATA0 são baixados separadamente para substituição manual.

## Validações e limitações

- Deck principal: 40–80 cartas; Extra/Fusion: até 15; Side: até 15.
- Até 3 cópias por carta sem lista carregada; DATA0 e YGL podem impor limites de 0 a 3.
- A lista YGL é importada/exportada no formato do Tag Force 1, com checksums; as restrições aplicadas ao DATA0 alteram os limites ativos nos registros de inventário.
- O ISO inclui a lista **Game Original** nos dados do módulo `LIBLIMITLIST.PRX`: 28 cartas proibidas, 53 limitadas e 12 semi-limitadas (93 no total). Ela é distinta do `YGTF000.YGL` deste save, identificado como `Effective Sept 1st,2006(GameOriginal)` e com 98 restrições. `DATABASE/LIMITLIST.EHP` contém os textos e recursos visuais da tela. A lista ativa também pode ser lida do DATA0 ou de arquivos YGL do save.
- A ISO é lida em modo somente leitura e não é enviada nem copiada pelo servidor.
- O suporte implementado é somente para o ISO US de Tag Force 1 (`ULUS10136`).

Teste com `npm test`.
