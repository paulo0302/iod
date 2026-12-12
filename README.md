# IOD

Editor de design pessoal para desktop e navegador (Electron + React + Canvas). Funciona sem conta e sem nuvem: os arquivos ficam no seu computador.

## Usar

- **No navegador:** abra a versão web pelo link do GitHub Pages deste repositório (Settings → Pages). No Chrome ou no Edge, ela pode ser instalada como app e funciona offline. Veja "Versão web" abaixo.
- **No Windows:** baixe `IOD-Setup-<versão>.exe` na página **Releases** deste repositório e instale. Arquivos `.iod` passam a abrir no IOD com um duplo clique.
  - O instalador não tem assinatura digital, então o Windows pode mostrar o aviso "O Windows protegeu o computador". Para continuar, clique em "Mais informações" e depois em "Executar assim mesmo".
- **Vindo do Figma:** o plugin "Exportar para IOD" transforma um arquivo do Figma num `.iod`. Veja o passo a passo em "Do Figma para o IOD" abaixo.

## Rodar

- `npm start`: compila e abre o app desktop.
- `npm run dev`: modo desenvolvimento, que recarrega ao editar o código.
- `npm run web`: só no navegador, em http://127.0.0.1:5173.
- `npm run dist:win`: gera o instalador do Windows na pasta `release`.
- `npm run build:figma`: compila o plugin do Figma em `figma-plugin/build`.

## Lançar uma versão

Para lançar uma versão nova, rode `npm version patch` (correções; use `minor` para recursos novos ou `major` para mudanças grandes) e depois `git push --follow-tags`.

O comando aumenta a versão no `package.json`, faz o commit e cria a tag (por exemplo, `v0.1.1`). Quando a tag chega ao GitHub, o workflow "Lançar versão" gera o instalador do Windows e publica o release com ele, em cerca de 5 minutos. O site também se atualiza, porque o push vai para a `main`.

## Etapa 1

### Parte A

- Páginas, frames, retângulo, elipse, linha, seta, polígono, estrela e texto.
- Selecionar, mover, redimensionar e girar; marquee; Alt+arrastar duplica.
- Agrupar e desagrupar (Ctrl+G, Ctrl+Shift+G); envolver em frame (Ctrl+Alt+G).
- Camadas com arrastar e soltar, renomear, ocultar e bloquear.
- Painel de propriedades: posição, tamanho, rotação, opacidade, raio dos cantos, texto, preenchimentos e contornos.
- Desfazer e refazer.
- Arquivos `.iod`: abrir, salvar e salvar como.

### Parte B

- **Caneta (P):**
  - clique cria cantos e arrastar cria curvas;
  - clicar no primeiro ponto fecha o caminho;
  - Enter ou Esc termina.
- **Edição de pontos** (Enter ou duplo clique num vetor):
  - arrastar pontos e alças (Alt quebra a simetria);
  - clicar no traço adiciona um ponto;
  - duplo clique num ponto alterna entre canto e curva;
  - Delete apaga o ponto selecionado.
- **Imagens:**
  - Ctrl+Shift+K, arrastar arquivos para o canvas ou colar (Ctrl+V);
  - viram retângulos com preenchimento de imagem (Preencher ou Ajustar);
  - ficam guardadas dentro do arquivo `.iod`.
- **Guias inteligentes:** encaixe nas bordas e centros dos vizinhos ao mover, desenhar e redimensionar.
- **Réguas:** Shift+R.
- **Exportar:** PNG, JPG, WebP ou SVG.

### Parte C

- **Tela de início** (Ctrl+Shift+H): arquivos recentes com miniatura, busca e filtro por rascunhos ou arquivos salvos.
- **Rascunhos:** um arquivo novo é salvo automaticamente, sem perguntar onde; renomeie com duplo clique no nome, na barra de cima.
- **Abas:** vários arquivos abertos ao mesmo tempo; Ctrl+W fecha a aba; as abas abertas voltam na próxima vez que você abrir o IOD.
- **Histórico de versões** (menu IOD → Mostrar histórico de versões):
  - uma versão automática a cada 10 minutos de edição;
  - Ctrl+Alt+S salva uma versão com nome;
  - clique numa versão para vê-la; "Restaurar esta versão" a traz de volta, e Ctrl+Z desfaz.
- No desktop, rascunhos e histórico ficam em `%APPDATA%\IOD\workspace`; no navegador, no armazenamento do próprio navegador.

## Etapa 2

### Parte A — gradientes e efeitos

- **Seletor de cor:** clique na amostra de um preenchimento ou contorno; tem quadrado de saturação e brilho, matiz, opacidade e hexadecimal.
- **Gradientes linear e radial:**
  - troque o tipo no topo do seletor;
  - clique na barra para adicionar uma cor e arraste para movê-la; Delete remove;
  - com o seletor aberto, arraste as alças no canvas para mudar a direção ou o raio.
- **Efeitos** (painel direito → Efeitos):
  - sombra projetada (X, Y, desfoque, expansão, cor);
  - sombra interna;
  - desfoque da camada;
  - desfoque do fundo (efeito vidro; precisa de um preenchimento semitransparente).
- Exportar em PNG/JPG/WebP inclui a área das sombras. O WebP mantém a transparência, como o PNG, e gera arquivos menores. O SVG leva gradientes, sombras e desfoque da camada, mas não o desfoque do fundo, que o SVG não tem.

### Parte B — auto layout e restrições

- **Auto layout** (Shift+A; Alt+Shift+A remove):
  - envolve a seleção num frame, ou liga o auto layout no frame selecionado;
  - direção, espaçamento e margens são lidos de como as camadas já estão.
- **No painel, seção Auto layout:**
  - direção vertical ou horizontal;
  - grade de alinhamento 3×3;
  - espaço entre itens, ou "Distribuir" para espalhar o espaço livre;
  - margens internas horizontal e vertical, ou de cada lado.
- **Tamanho de cada camada:** Fixa, Abraçar conteúdo ou Preencher contêiner.
  - Redimensionar à mão volta para Fixa.
- **Reordenar:** arraste um item dentro do frame com auto layout; uma linha mostra onde ele vai entrar. Arrastar uma camada para dentro do frame também a coloca no fluxo.
- **Posição absoluta:** tira a camada do fluxo sem tirá-la do frame.
- **Restrições** (frames sem auto layout):
  - esquerda, direita, esquerda e direita, centro ou escala, e o mesmo na vertical;
  - clique nos lados do quadrado ou use as listas;
  - ao redimensionar o frame, as camadas seguem a regra.

### Parte C — operações booleanas

- **Combinar camadas:** selecione duas ou mais e use o botão de booleanas na barra inferior:
  - União, Subtração (a camada de baixo menos as de cima), Interseção e Exclusão;
  - o resultado é uma camada "Booleana" com o estilo da camada de baixo.
- **Continua editável:**
  - as camadas originais ficam dentro dela no painel de camadas;
  - mova ou redimensione uma delas (duplo clique para entrar) e o resultado se atualiza na hora;
  - booleanas podem conter outras booleanas.
- **Trocar a operação:** com a booleana selecionada, pelo painel direito (Operação booleana) ou pela barra inferior.
- **Achatar (Ctrl+E):** transforma formas e booleanas num vetor comum com o contorno atual, furos incluídos.
- **Desagrupar (Ctrl+Shift+G):** desfaz a booleana e devolve as camadas originais.

## Etapa 3

### Parte A — componentes e instâncias

- **Criar componente (Ctrl+Alt+K** ou o botão ❖ na barra inferior):
  - um frame selecionado vira componente principal;
  - outras seleções são envolvidas num componente novo.
  - Componentes e instâncias aparecem em roxo, no canvas e nas camadas.
- **Instâncias:**
  - "Criar instância" no painel direito;
  - clique num componente na aba **Ativos**, ou arraste-o para o canvas;
  - copiar, duplicar ou arrastar com Alt um componente principal também cria uma instância.
- **Tudo que você muda no componente principal chega às instâncias:**
  - cores, textos, tamanhos, efeitos, auto layout;
  - camadas adicionadas, removidas ou reordenadas.
- **Substituições:**
  - mude uma propriedade numa instância (por exemplo o texto de um botão) e ela deixa de seguir o principal só nessa propriedade;
  - o resto continua seguindo.
- **Estrutura protegida:**
  - clique seleciona a instância inteira; duplo clique entra nela;
  - dentro de uma instância não dá para apagar, mover ou reagrupar camadas, só mudar as propriedades delas.
- **Painel da instância:**
  - trocar o componente que ela mostra;
  - ir para o componente principal;
  - Redefinir (desfaz as substituições);
  - Desanexar (Ctrl+Alt+B), que transforma a instância em camadas comuns.
- **Componentes dentro de componentes:**
  - instâncias podem ficar dentro de outros componentes, e as mudanças passam por todos os níveis;
  - o IOD impede que um componente contenha a si mesmo.
- Se o componente principal for apagado, as instâncias continuam no arquivo e o painel avisa.

### Parte B — variantes e propriedades de componente

- **Variantes:**
  - com um componente selecionado, "Nova variante" cria um **conjunto de componentes** (borda tracejada roxa) com uma cópia;
  - vários componentes selecionados viram variantes com "Combinar como variantes".
- **Nomes das variantes:**
  - cada variante guarda seus valores no nome, como `Tipo=Primário, Tamanho=Grande`;
  - edite-os no painel da variante;
  - no painel do conjunto, renomeie propriedades, adicione outras e crie variantes;
  - Ctrl+D numa variante também cria uma variante.
- **Instâncias de um conjunto:**
  - têm um seletor para cada propriedade de variante;
  - ao trocar de variante, o texto e outras substituições continuam valendo nas camadas de mesmo nome.
- **Propriedades de texto e booleanas:**
  - selecione uma camada dentro do componente e, em "Propriedade do componente", ligue o texto dela ou a visibilidade a uma propriedade (ou crie uma nova);
  - no conjunto, as propriedades valem para todas as variantes.
- **Na instância:** um campo para cada propriedade de texto e uma caixa para cada booleana (por exemplo "Mostrar ícone").
- **Ativos:** um conjunto aparece como um item só e insere a primeira variante.

### Parte C — estilos

- **Tipos:**
  - estilos de cor (para preenchimento ou contorno);
  - estilos de texto (fonte, peso, tamanho, altura da linha);
  - estilos de efeito (sombras e desfoques).
- **Criar:**
  - nas seções Preenchimento, Contorno, Texto ou Efeitos, clique no botão de estilos (quatro pontos) e em "Criar estilo com os valores atuais";
  - use `/` no nome para agrupar, como `Cores/Primária`.
- **Aplicar:** o mesmo botão lista os estilos do arquivo; clique num para usá-lo nas camadas selecionadas.
- **Editar:**
  - com nada selecionado, o painel direito mostra os **estilos locais**;
  - clique num estilo para editar os valores e dê duplo clique para renomear;
  - todas as camadas que usam o estilo mudam juntas, instâncias de componentes incluídas.
- **Desanexar:**
  - o botão ao lado do nome do estilo deixa a camada com os valores atuais, sem o vínculo;
  - mudar à mão a cor, a fonte ou os efeitos de uma camada com estilo também a desanexa.
- **Excluir um estilo:** as camadas mantêm os valores dele. Ctrl+Z desfaz edições e exclusões de estilos.

### Parte D — variáveis

- **Onde ficam:**
  - com nada selecionado, a seção **Variáveis locais** do painel direito mostra quantas existem; "Abrir variáveis" abre a janela de edição;
  - com camadas selecionadas, a seção **Variáveis** tem o botão "Editar variáveis".
- **Coleções e modos:**
  - variáveis ficam em coleções (por exemplo "Tema");
  - cada coleção tem um ou mais modos (por exemplo "Claro" e "Escuro"), e cada variável guarda um valor por modo;
  - "Novo modo" copia os valores do primeiro modo; o nome da coleção, dos modos e das variáveis se edita direto na tabela.
- **Tipos:** cor, número, texto e booleano. Uma variável também pode apontar para outra do mesmo tipo (botão ↪ ao lado do valor); referências circulares são recusadas.
- **Ligar a uma camada:**
  - na seção Variáveis, o **+** lista as propriedades que podem seguir uma variável: cor do preenchimento e do contorno, largura, altura, raio dos cantos, opacidade (em %), espessura do contorno, espaçamento e margens do auto layout, tamanho da fonte, texto e visibilidade;
  - escolha a variável na lista; mudar o valor dela muda todas as camadas ligadas;
  - o botão ao lado desliga a propriedade, mantendo o valor atual; editar a propriedade à mão também a desliga.
- **Trocar de modo:**
  - selecione um frame (ou nada, para a página) e escolha o modo da coleção na seção Variáveis;
  - tudo dentro dele passa a usar esse modo; "Automático" volta a herdar o modo de cima (ou o primeiro modo).
- **Excluir:**
  - camadas ligadas a uma variável excluída mantêm o valor;
  - variáveis que apontavam para ela passam a guardar o valor dela.
- Ctrl+Z desfaz edições de variáveis, ligações e trocas de modo.

## Etapa 4

### Parte A — conexões de protótipo

- **Aba Protótipo:** o painel direito tem as abas **Design** e **Protótipo** (atalho Shift+E). Na aba Protótipo, o canvas mostra as conexões em azul.
- **Telas:** frames colocados direto na página são as telas do protótipo.
- **Ligar telas:**
  - selecione uma camada dentro de um frame e arraste a bolinha azul à direita dela até outro frame;
  - isso cria uma interação "Ao clicar → Navegar para" (ou muda o destino da que já existe);
  - a primeira conexão da página também cria o **Fluxo 1**, começando na tela de origem.
- **Interações** (botão + na seção Interações):
  - gatilhos: ao clicar, ao passar o mouse, ao pressionar, após atraso (em ms);
  - ações: navegar para, voltar, abrir sobreposição, fechar sobreposição, rolar até uma camada da mesma tela, abrir link (http, https ou mailto);
  - animações: instantâneo, dissolver, animação inteligente, mover para dentro/fora, empurrar, deslizar para dentro/fora, com direção, curva e duração;
  - sobreposições: posição (centro, topo, base), fechar ao clicar fora, escurecer o fundo. No canvas, elas aparecem tracejadas.
- **Fluxos:**
  - com um frame selecionado, a seção **Ponto de partida** adiciona, renomeia e remove fluxos que começam nele;
  - com nada selecionado, a seção **Fluxos** lista todos os fluxos da página;
  - no canvas, cada fluxo aparece como uma etiqueta azul acima da tela inicial.
- Conexões para telas excluídas deixam de aparecer. Ctrl+Z desfaz interações e fluxos, e tudo é salvo no arquivo.

### Parte B — apresentação

- **Abrir:** o botão ▶ azul da barra superior (ou Ctrl+Alt+Enter) apresenta o fluxo da tela selecionada, ou o primeiro fluxo, ou a primeira tela. O ▶ ao lado de cada fluxo, na aba Protótipo, apresenta aquele fluxo.
- **Na apresentação:**
  - os gatilhos funcionam: clicar, passar o mouse (dispara ao entrar na camada), pressionar (dispara ao apertar) e após atraso (conta a partir de quando a tela aparece);
  - as animações tocam entre as telas: instantâneo, dissolver, mover, empurrar, deslizar e animação inteligente (camadas com o mesmo nome nas duas telas se movem, mudam de tamanho, cor, opacidade e arredondamento; as outras aparecem ou somem aos poucos);
  - voltar toca ao contrário a animação de entrada;
  - sobreposições abrem por cima da tela, na posição escolhida, com o fundo escurecido se pedido; navegar de dentro de uma sobreposição fecha as sobreposições;
  - rolar até uma camada anima a rolagem da tela; links abrem no navegador.
- **Barra:** escolher o fluxo, Voltar (←), Reiniciar (R), ajustar à largura (o padrão, como no Figma: a tela ocupa a largura e uma tela alta rola com a roda do mouse, setas, Page Up/Down ou espaço) ou à janela (a tela inteira encolhe para caber), Tela cheia (F) e Fechar (Esc; com uma sobreposição aberta, o Esc a fecha primeiro).
- Clicar onde não há interação destaca em azul as áreas clicáveis.
- As teclas ficam com a apresentação enquanto ela está aberta; o editor não recebe nenhuma.

## Etapa 5

### Parte A — comentários

- **Ferramenta Comentário** (C, ou o balão na barra inferior): clique em qualquer lugar do canvas, escreva e aperte Enter (Shift+Enter quebra a linha). O alfinete fica preso à camada clicada e a acompanha quando ela se move.
- **Conversa:** clicar no alfinete abre a conversa ao lado dele, onde dá para responder, editar ou excluir mensagens (excluir a primeira exclui a conversa) e marcar como resolvido (✓). Esc ou um clique no canvas fecha.
- **Mover:** arraste o alfinete para outro lugar; ele passa a seguir a camada que estiver embaixo.
- **Painel:** com a ferramenta ativa, o painel direito lista os comentários da página (clicar leva até o alfinete), mostra ou esconde os resolvidos e guarda **Seu nome**, que vale para este computador.
- **Shift+C** mantém os alfinetes visíveis com as outras ferramentas.
- Os comentários são salvos no arquivo e Ctrl+Z desfaz as mudanças neles. Se a camada de um alfinete for excluída, ele volta para onde foi colocado.

### Parte B — Dev Mode

- **Ligar e desligar:** o botão **Dev** na barra superior ou Shift+D. No Dev Mode o design só é inspecionado: as ferramentas de desenho somem e arrastar, apagar ou digitar atalhos não muda nada.
- **Inspecionar:** um clique escolhe a camada mais funda sob o ponteiro (o nome de um frame escolhe o frame; Esc sobe para a camada de fora). O painel direito mostra:
  - medidas (largura, altura, posição dentro do pai, rotação, raio, opacidade);
  - layout automático (direção, espaço, margens, alinhamento);
  - tipografia e o texto da camada;
  - cores de preenchimento e contorno, efeitos, e o estilo ou a variável de cada valor;
  - clicar em qualquer valor o copia.
- **Código:** CSS da camada em px ou rem, com o layout automático como flexbox, gradientes, bordas, sombras e desfoques. Valores ligados a variáveis aparecem como `var(--nome, valor)` e as variáveis usadas vêm num bloco `:root`. "Copiar CSS" copia tudo.
- **Medir:** com uma camada selecionada, passe o mouse sobre outra para ver as distâncias em vermelho (entre as duas, ou até as bordas de quem contém a outra).
- **Pronto para desenvolvimento:** um frame da página pode ser marcado como pronto; ele ganha a etiqueta verde "✓ Pronto" no canvas, e a lista do painel (sem nada selecionado) leva até ele. A marca é salva no arquivo.
- **Exportar:** a seção Exportar do painel exporta a camada inspecionada.

### Parte C — plugins

- **Abrir:** menu principal → **Plugins…**. **Executar último plugin** (Ctrl+Alt+P) roda de novo o último usado.
- **Incluídos:** *Numerar camadas* (renomeia a seleção em ordem de leitura), *Organizar em grade* (arruma a seleção numa grade com 16 px de espaço) e *Paleta de cores* (abre um painel, escolhe uma cor e gera os tons num frame novo). Use **Duplicar** para ver o código e mudar uma cópia.
- **Seus plugins:** **Novo plugin** abre um editor de JavaScript com a referência da API; **Importar .js…** carrega um arquivo. Os plugins ficam guardados neste computador e servem para todos os arquivos.
- **API:** o objeto `iod` lê a seleção e a página, cria, altera, remove e seleciona camadas, mostra avisos e abre um painel próprio (`iod.ui.show`) que conversa com o plugin por mensagens. Cada valor é conferido: tipos, cores `#rrggbb` e propriedades fora da lista voltam como erro com a explicação.
- **Segurança:** cada plugin roda isolado (um worker dentro de um iframe em sandbox). Ele não acessa a internet, os arquivos, o armazenamento do IOD nem a janela do app; só mexe no documento pelas funções da API, e apenas na página aberta.
- Uma execução se desfaz inteira com Ctrl+Z. Um plugin travado não congela o editor: **Parar** (no canto do canvas) ou o × do painel o encerra. Plugins não rodam no Dev Mode nem em versões antigas.

## Etapa 6

### Parte A — mesclagem, máscaras, contornos e grades

- **Modo de mesclagem:** em Aparência, ao lado da opacidade: Atravessar, Normal, Escurecer, Multiplicar, Superexposição de cor, Clarear, Tela, Subexposição de cor, Soma, Sobrepor, Luz suave, Luz forte, Diferença, Exclusão, Matiz, Saturação, Cor e Luminosidade. Em grupos e frames, *Atravessar* deixa os filhos misturarem com o que está abaixo do grupo; *Normal* os mantém isolados. Sai também na exportação SVG e no CSS do Dev Mode (`mix-blend-mode`).
- **Máscara:** selecione as camadas e use **Usar como máscara** (Ctrl+Alt+M ou o botão na barra inferior). Elas viram um "Grupo de máscara" e a camada de baixo passa a recortar, pela transparência, todas as camadas acima dela no mesmo grupo. A máscara não aparece, o grupo assume o tamanho dela e o painel de camadas a marca com um ícone próprio. Ctrl+Alt+M com a máscara selecionada a desfaz.
- **Contornos:** abaixo da lista de contornos:
  - pontas (retas, redondas, quadradas) para linhas e vetores;
  - cantos (vivos, chanfrados, redondos);
  - contorno sólido ou tracejado, com o tamanho do traço e do espaço.
- **Por lado:** em retângulos e frames, **Por lado** dá uma espessura a cada lado (topo, direita, base, esquerda).
- **Grade de layout:** em frames, adicione grades de colunas, linhas ou quadriculadas. Colunas e linhas têm quantidade, alinhamento (esticar, início, centro, fim), largura, espaçamento e margem, além de cor e opacidade. As grades só aparecem durante a edição e não são exportadas. Ctrl+Shift+4 (ou o menu de zoom) mostra e oculta todas.

### Parte B — seções

- **Criar:** ferramenta **Seção** (Shift+S, ou a seta ao lado do Frame na barra inferior). Arraste no canvas: a seção nova recolhe as camadas da página (ou da seção onde foi desenhada) que ficaram inteiras dentro dela. **Envolver em seção**, no mesmo menu, cria uma seção com 40 px de folga ao redor da seleção.
- **Onde ficam:** só na página ou dentro de outras seções. Não entram em frames, grupos, componentes nem máscaras, e não podem ser agrupadas: ao soltar uma seção sobre um frame, ela fica na seção ou na página por baixo.
- **No canvas:** o nome aparece numa etiqueta dentro do canto superior esquerdo; clique nela para selecionar ou arraste para mover a seção com tudo o que há dentro. Redimensionar a seção não mexe no conteúdo. Seções não giram e não têm opacidade, mesclagem nem efeitos; têm preenchimento e contorno.
- **Telas:** frames dentro de seções continuam sendo telas, ou seja, para o protótipo (conexões, fluxos, apresentação, rolagem e áreas clicáveis), para o Dev Mode e para o "Pronto para desenvolvimento". Uma seção inteira também pode ser marcada como pronta.

### Parte C — barra de ferramentas

A barra inferior agrupa as ferramentas. O botão mostra a última ferramenta usada do grupo, e a seta ao lado lista todas com seus atalhos.

- **Mover** (V), **Mão** (H) e **Escala** (K). A Escala redimensiona proporcionalmente a camada e tudo o que está dentro dela: contornos, raios, textos, efeitos, espaçamentos e grades crescem juntos. O lado oposto à alça fica parado.
- **Frame** (F), **Seção** (Shift+S) e **Fatia** (S). A fatia marca uma área de exportação: não aparece no desenho, só tem um contorno tracejado, e o clique dentro dela seleciona o que está embaixo. Exportada (PNG, JPG, WebP ou SVG), ela gera a imagem de tudo o que está na página naquela área.
- **Formas**, mais **Imagem…**.
- **Caneta** (P) e **Lápis** (Shift+P). O lápis desenha à mão livre e vira um vetor aberto suavizado, com 2 px de espessura e pontas redondas.
- **Texto** (T).
- **Comentário** (C), **Anotação** (Y) e **Medição** (Shift+M). Esses três também funcionam no Dev Mode.
  - **Anotação:** clique numa camada e escreva a nota. Ela aparece num cartão ao lado da camada; clique no cartão para editar ou remover.
  - **Medição:** clique numa camada e depois em outra para guardar a distância entre elas, em rosa. No modo Medição, clique no número para apagar a medição.
  - O menu do grupo mostra e oculta comentários, anotações e medições.
- **Ações** (Ctrl+K): uma busca com todas as ferramentas e comandos. Inclui seleção, organização, visualização, modos, arquivo e plugins. A busca ignora acentos; use as setas e Enter para escolher.
- **Modo:** Design, Protótipo (Shift+E) ou Dev Mode (Shift+D). No Dev Mode a barra mostra só navegação, anotações e medições.

## Etapa 7 — texto

- **Fontes do computador:** o seletor de fonte lista as famílias instaladas e mostra cada nome na própria fonte. Digite para filtrar e escolha com as setas e Enter. No app de desktop a lista completa vem do sistema; no navegador, o IOD testa as fontes mais comuns.
- **Estilos por trecho:** com o texto em edição, selecione caracteres (arrastando, com Shift+clique, duplo clique para uma palavra ou triplo para o parágrafo). Fonte, peso, tamanho, itálico, espaçamento entre letras, decoração, maiúsculas, cor e lista passam a valer só para o trecho. O painel mostra quantos caracteres estão selecionados, e usar o painel não fecha a edição. Sem trecho selecionado, a mudança vale para a camada inteira.
- **Atalhos:**
  - Ctrl+B: negrito
  - Ctrl+I: itálico
  - Ctrl+U: sublinhado
  - Ctrl+Shift+X: tachado
  - Ctrl+Shift+8: lista com marcadores
  - Ctrl+Shift+7: lista numerada

  Eles valem para o trecho selecionado ou, fora da edição, para as camadas de texto selecionadas.
- **Parágrafos:** altura da linha, espaço entre parágrafos e alinhamento à esquerda, ao centro, à direita ou justificado. As listas têm recuo e numeração automática.
- **Mais opções de texto:**
  - decoração (sublinhado, tachado);
  - maiúsculas (MAIÚSCULAS, minúsculas, Iniciais Maiúsculas, sem mudar o texto digitado);
  - listas;
  - truncar com "…", com limite de linhas opcional.
- **Caixa de texto:** largura automática, altura automática ou **tamanho fixo**. Arrastar a borda de cima ou de baixo também fixa o tamanho. No tamanho fixo, o texto pode ser alinhado ao topo, ao centro ou à base.
- O texto rico sai igual na exportação SVG. O CSS do Dev Mode inclui itálico, espaçamento, decoração, `text-transform`, listas e truncamento, e avisa quando há trechos com estilo próprio.

## Etapa 8 — imagens, vídeo e desenho

- **Ajuste da imagem:** no preenchimento de imagem, escolha entre Preencher, Ajustar, Recortar e Repetir. Em Repetir, o tamanho do bloco é definido em %.
- **Recortar:** o botão Recortar (ou o modo Recortar) mostra a imagem inteira, esmaecida, em volta da camada.
  - Arraste a imagem para reposicioná-la.
  - Arraste um canto para mudar o tamanho, mantendo a proporção.
  - Enter, Esc ou Concluir terminam o recorte.
- **Girar 90°:** gira só a imagem, não a camada.
- **Ajustes:** exposição, contraste, saturação, temperatura, matiz, realces e sombras, de −100 a 100.
  - Um duplo clique no controle zera aquele ajuste.
  - "Redefinir ajustes" zera todos.
- **Trocar imagem:** troca o arquivo e mantém todos os ajustes.
- **GIF animado:** se move no canvas e na apresentação.
- **Vídeo:**
  - Arquivos MP4 e WebM de até 100 MB entram como preenchimento, por arrastar, colar ou Imagem….
  - No canvas aparece o primeiro quadro.
  - Na apresentação do protótipo o vídeo toca em loop, sem som.
- **Modo de desenho (lápis, Shift+P):** com o lápis ativo, uma barra acima da barra de ferramentas define o pincel, o perfil de largura, a espessura e a cor dos próximos traços.
  - Pincéis: Liso, Áspero, Caligrafia (pena a 45°) e Pontilhado.
  - Perfis de largura: Uniforme, Afinar nas pontas, Afinar no fim, Afinar no início e Engrossar no meio.
  - Com caneta (stylus), a pressão define a largura ao longo do traço; desmarque "Pressão" para não usar.
- **Pincel e perfil em traços existentes:** vetores e linhas selecionados mostram Pincel e Perfil de largura na seção Contorno.
- **Exportação:**
  - O SVG exportado sai igual ao canvas: imagens ajustadas ou giradas viram PNG, Repetir vira `<pattern>`, o vídeo sai como o quadro atual e os traços de pincel viram formas preenchidas.
  - A área exportada agora inclui a espessura dos contornos.

## Etapa 9 — layout avançado

- **Quebra de linha (wrap):** no auto layout horizontal, o botão ↵ manda para a linha de baixo os itens que não cabem na largura.
  - Há espaço entre linhas próprio, que também pode ser "Auto" (distribuir linhas).
  - O alinhamento vale para cada linha e para o bloco de linhas.
  - Itens que preenchem dividem a sobra da sua linha.
- **Grade:** a terceira direção (⊞) organiza os itens em colunas e linhas.
  - Ao ativar, o IOD escolhe uma grade quase quadrada para os itens.
  - Colunas e linhas podem ser **Flexíveis** (dividem o espaço livre pelo peso, como `fr`), **Fixas** (em px) ou **Abraçar** (do tamanho do conteúdo).
  - Há espaço separado entre colunas e entre linhas.
  - As linhas crescem sozinhas quando os itens não cabem.
  - Com uma grade ou um item dela selecionado, as células aparecem tracejadas no canvas.
- **Célula da grade:** o item ocupa a próxima célula livre (posição automática) ou uma linha e coluna escolhidas.
  - Pode ocupar várias colunas e linhas.
  - Fica num dos 9 pontos da célula, ou preenche a célula quando a largura ou a altura está em "Preencher contêiner".
  - Arrastar um item para uma célula o coloca nela.
- **Largura e altura mín./máx.:** valem para frames com auto layout e para os itens deles.
  - Um frame que abraça o conteúdo para no máximo.
  - Itens que preenchem respeitam os limites, e a sobra vai para os outros.
- **Linha de base:** no layout horizontal, alinha os itens pela primeira linha de texto (frames usam o primeiro texto dentro deles).
- **Mais opções de layout:**
  - incluir contornos no layout (as margens deixam espaço para o contorno do frame, e os contornos dos itens ocupam espaço);
  - empilhamento "primeiro por cima", útil com espaçamento negativo.
- **Restrições dentro do auto layout:** camadas com posição absoluta acompanham o frame pelas restrições delas quando ele muda de tamanho.
- O CSS do Dev Mode traz `display: grid` com as colunas, linhas e posições, `flex-wrap`, `align-content`, `align-items: baseline` e `min-`/`max-width`/`height`.

## Etapa 10 — prototipagem avançada

- **Várias ações por interação:** cada interação tem um gatilho e uma lista de até 20 ações, executadas em ordem.
  - Use "+ Ação" para acrescentar e ↑ ↓ para reordenar.
  - Arquivos antigos, com uma ação por interação, abrem sem perda.
- **Novos gatilhos:**
  - Tecla (pressione a tecla, com Ctrl/Alt/Shift, no campo do painel);
  - Ao arrastar (o ponteiro anda mais de 6 px apertado);
  - Quando o mouse entra e Quando o mouse sai;
  - Ao apertar o botão e Ao soltar o botão.
  - Os gatilhos "Enquanto o mouse está em cima" e "Enquanto pressiona" desfazem trocas de variante e fecham sobreposições quando terminam.
- **Novas ações:**
  - **Trocar sobreposição:** substitui a sobreposição aberta.
  - **Mudar para:** troca a variante de uma instância (componentes interativos). Com "Animação inteligente", as camadas de mesmo nome deslizam entre as duas variantes.
  - **Definir variável:** o valor é uma expressão.
  - **Definir modo de variável:** troca o modo de uma coleção para a página inteira (por exemplo, tema claro ou escuro).
  - **Condição:** "Se … Então … Senão", com até 3 níveis de ações aninhadas.
- **Expressões:**
  - Aceitam números, "texto", verdadeiro/falso e variáveis entre chaves (`{Contador}` ou `{Coleção/Nome}`).
  - Operadores: `+ - * / %`, `== != < > <= >=`, `&& || !` e parênteses. Um `+` com texto junta os textos.
  - O painel aponta o erro enquanto você digita. Na apresentação, um erro aparece na barra superior, e a ação é ignorada.
- **Variáveis na apresentação:**
  - O que o protótipo muda (variáveis, modos, variantes) vale só durante a apresentação. O arquivo não muda.
  - "Reiniciar" volta ao estado inicial.
  - Editar o arquivo durante a apresentação mantém o estado do protótipo.
- **Curvas de animação:** além das anteriores, há curvas que recuam ou passam do ponto ("Recuar e acelerar", "Passar e voltar" e "Recuar, passar e voltar"), quatro molas (suave, rápida, saltitante e lenta), cuja duração vem da física, e a "Curva personalizada", uma Bézier com x1, y1, x2 e y2.
- **Rolagem:**
  - Um frame dentro de uma tela pode rolar o conteúdo (vertical, horizontal ou nas duas direções) com a roda do mouse. Shift rola de lado.
  - A roda rola o frame mais interno sob o ponteiro que ainda pode rolar naquela direção; depois, a tela.
  - Na seção "Rolagem" do painel Protótipo, camadas de uma tela (ou de um frame que rola) podem ficar **fixas** ou **grudar no topo**.
  - "Rolar até" rola o frame que contém a camada, ou a tela.
- **Correção:** trocar a variante de uma instância (também no modo Design) preserva as interações definidas nela.

## Etapa 11 — bibliotecas

- **Publicar:** no painel Ativos, o botão Bibliotecas abre a janela de bibliotecas. Em "Este arquivo", publique os componentes, os conjuntos de variantes, os estilos e as variáveis do arquivo, com uma descrição opcional.
  - Nomes que começam com "." ou "_" ficam privados: não aparecem para quem usa a biblioteca, mas vão junto quando um componente publicado depende deles.
  - Depois de editar, a janela lista o que mudou (novo, alterado, removido). "Publicar alterações" gera uma nova versão.
  - "Despublicar" tira a biblioteca da lista. Os arquivos que já a usam mantêm as cópias que têm.
  - As bibliotecas ficam no espaço de trabalho local (na pasta `libraries` do aplicativo de desktop). Nada vai para a nuvem.
- **Usar:** em "Disponíveis", "Usar" ativa uma biblioteca no arquivo.
  - Os estilos e as variáveis dela aparecem nos seletores, agrupados pelo nome da biblioteca. Eles são só leitura: para mudá-los, edite o arquivo da biblioteca e publique de novo.
  - Os componentes aparecem no painel Ativos, numa seção por biblioteca. Clique ou arraste para o canvas. O arquivo copia o componente e o que ele usa (componentes, estilos e variáveis) só no primeiro uso.
  - A busca do painel Ativos filtra os componentes do arquivo e os das bibliotecas.
- **Atualizações:**
  - Quando uma biblioteca usada tem versão nova, a aba Ativos ganha um ponto, e o painel mostra um aviso com "Revisar".
  - A janela lista o que muda. "Aceitar atualização" troca as cópias de uma vez (um único passo de desfazer), e as instâncias mantêm os overrides.
- **Trocar biblioteca:** troca os componentes, os estilos e as variáveis de uma biblioteca pelos de mesmo nome de outra. Componentes casam por conjunto e variante; estilos, por tipo e nome; variáveis, por coleção, nome e tipo, e os modos, por nome. Os usos sem correspondente continuam na biblioteca antiga, e a janela diz quantos são.
- **Remover:** só funciona quando nada do arquivo usa a biblioteca. Se algo usa, a janela diz quantas instâncias, camadas com estilos e usos de variáveis dependem dela.
- Uma biblioteca despublicada continua no arquivo com as cópias já feitas, marcada "(não publicada)" no painel Ativos.

## Etapa 12 — arquivos

- **Importar SVG:** arraste um arquivo `.svg` para o canvas, use Ctrl+Shift+K (Inserir imagem ou SVG) ou cole o código SVG com Ctrl+V.
  - O SVG vira um frame do tamanho dele com camadas editáveis: retângulos e elipses (quando não estão girados), vetores para caminhos e polígonos, grupos, texto e imagens embutidas.
  - O que entra: classes e estilos do `<style>`, `<use>` e símbolos, transformações, gradientes lineares e radiais, opacidades, traços (espessura, pontas, junções e tracejado) e a regra de preenchimento `evenodd`, que mantém os furos. No texto entram negrito, itálico, cor e tamanho por trecho, e várias linhas.
  - O que fica de fora, com aviso: recortes, máscaras, filtros, padrões, marcadores, texto em caminho e imagens externas. Scripts e links externos são descartados.
- **Regra de preenchimento:** os vetores guardam a regra (nonzero ou evenodd). Ela vale no desenho, na exportação SVG e nas operações booleanas.
- **Exportar PDF:** escolha PDF no formato de exportação. Cada camada exportada vira uma página do tamanho dela (1 px = 1 pt).
  - O menu **Exportar frames para PDF…** junta todos os frames da página, inclusive os que estão dentro de seções, num único PDF, em ordem de leitura (de cima para baixo, da esquerda para a direita).
  - No app de desktop o PDF é vetorial, com texto selecionável. No navegador, cada página vai como imagem em 2x.
- **Branches** (menu → Branches…, ou Ações):
  - **Criar:** dê um nome e o IOD cria uma cópia do arquivo, aberta numa aba nova. A barra superior mostra a etiqueta do branch, e o arquivo principal não muda.
  - **Revisar e mesclar** (na etiqueta do branch): a janela lista, página por página, o que o branch mudou, o que o principal mudou desde que o branch foi criado e os conflitos, isto é, camadas ou estilos e variáveis que os dois mudaram. Em cada conflito você escolhe entre Branch e Principal.
  - **Mesclar no principal:** abre o principal com as alterações aplicadas, como um passo de desfazer. Cada camada vem do lado que a mudou, e os conflitos seguem a escolha feita. Depois disso, o branch fica igual ao resultado.
  - **Atualizar com o principal:** traz para o branch as mudanças feitas no principal, sem perder as do branch.
  - O histórico de versões do branch registra o início, cada mesclagem e cada atualização. Na tela de início, os branches aparecem como "Branch".
  - Branches não publicam bibliotecas: mescle e publique a partir do principal.
- **Código no Dev Mode:** além de CSS, a seção Código gera **SwiftUI** (iOS) e **Jetpack Compose** (Android) para a camada e o que ela contém.
  - O auto layout vira HStack/VStack ou Row/Column, com espaçamento, margens e alinhamento.
  - Também entram fundos, gradientes, cantos, bordas, sombras, opacidade, rotação e texto (fonte, peso, tamanho, cor e altura da linha).
  - Vetores e imagens viram recursos nomeados para exportar. Valores ligados a variáveis ou estilos trazem o nome num comentário.
  - A linguagem escolhida fica guardada.

## Versão web

O IOD também roda no navegador, com os mesmos recursos do app de desktop.

- **Gerar e servir:** `npm run build:web` gera a pasta `dist`, e `npm run preview:web` serve essa pasta em http://127.0.0.1:4173.
  - A pasta `dist` funciona em qualquer servidor de arquivos estáticos, inclusive dentro de uma subpasta, porque os caminhos são relativos.
  - Para instalar e usar offline, o navegador exige HTTPS ou `localhost`/`127.0.0.1`.
- **Instalar como app:** no Chrome ou no Edge, use o ícone de instalar na barra de endereço. O IOD abre em janela própria e funciona sem internet, porque o service worker guarda todos os arquivos do app.
  - Depois de instalado, o sistema pode abrir arquivos `.iod` diretamente no IOD web.
- **Arquivos no computador** (Chrome e Edge):
  - Ctrl+O abre um `.iod` do disco, e Ctrl+S grava de volta no mesmo arquivo. "Salvar como" e as exportações (PNG, JPG, WebP, SVG, PDF) pedem um local para salvar.
  - Os arquivos aparecem em "Arquivos salvos" na tela inicial. Quando você reabre o navegador, ele pede permissão de novo para acessar o arquivo.
- **Em outros navegadores** (Firefox, Safari):
  - O IOD trabalha com rascunhos guardados no navegador. Abrir um `.iod` cria um rascunho, "Salvar como" baixa uma cópia e as exportações vão para Downloads.
- **Diferenças em relação ao desktop:** o PDF sai com cada página como imagem, e não vetorial. Os rascunhos, versões e bibliotecas ficam guardados no próprio navegador, separados dos do app de desktop.

## Do Figma para o IOD

Dá para levar um projeto feito no Figma para o IOD com o plugin **"Exportar para IOD"**, que fica na pasta `figma-plugin`. Ele roda dentro do Figma e gera um arquivo `.iod`. O plugin usa a API oficial de plugins do Figma, então funciona no plano grátis, sem token e sem internet. Ele só lê o arquivo e não altera nada no seu design.

### 1. Pegar o plugin

Escolha um dos dois jeitos:

- **Pronto para usar:** na página **Releases** deste repositório, baixe `IOD-Figma-Plugin-<versão>.zip` e descompacte numa pasta. Os releases trazem esse zip a partir da versão 0.2.0.
- **A partir do código:** clone o repositório e rode `npm ci` e depois `npm run build:figma`. O plugin fica pronto na pasta `figma-plugin`.

Nos dois casos, você vai usar o arquivo `manifest.json` dessa pasta.

### 2. Instalar no Figma (só uma vez)

1. Abra o **Figma para desktop**, o programa instalado. No navegador não funciona, porque o Figma web não aceita plugins em desenvolvimento.
2. Abra qualquer arquivo de design.
3. Clique no **logo do Figma**, no canto superior esquerdo, para abrir o menu principal.
4. Vá em **Plugins → Development → Import plugin from manifest…**. Com o Figma em português: **Plugins → Desenvolvimento → Importar plugin do manifesto…**.
5. Escolha o `manifest.json` do passo 1 e clique em **Abrir**.
6. O Figma mostra o aviso **"Exportar para IOD has been imported"**. O plugin fica instalado na sua conta e aparece em **Plugins → Development** em qualquer arquivo.

### 3. Exportar o projeto

1. No Figma, abra o arquivo que você quer levar para o IOD.
2. Abra o menu principal e vá em **Plugins → Development → Exportar para IOD**. Depois da primeira vez, **Ctrl+Alt+P** roda o último plugin usado.
3. No painel, escolha o que exportar:
   - **Arquivo inteiro**: todas as páginas;
   - **Só a página atual**;
   - **Só a seleção**: selecione as camadas antes de abrir o plugin.
4. Clique em **Exportar .iod**. O painel mostra o progresso, como "Convertendo camadas…" e "Copiando imagens…".
5. Quando o Figma perguntar onde salvar, escolha uma pasta (por exemplo, Downloads) e clique em **Salvar**.
6. No fim, o painel mostra um resumo: quantas páginas, camadas, componentes, estilos, variáveis e imagens vieram, e o que ficou aproximado ou de fora.

### 4. Abrir no IOD

1. Abra o IOD.
2. Aperte **Ctrl+O**, ou clique em **Abrir arquivo** na tela inicial, e escolha o arquivo `.iod`. Com o IOD instalado, um duplo clique no arquivo também abre.
3. Se aparecerem colunas coloridas por cima dos frames, são as grades de layout do Figma. **Ctrl+Shift+4** esconde ou mostra as grades, como no Figma.
4. Para guardar as alterações, use **Ctrl+S**. A partir daí, o arquivo é um projeto normal do IOD.

Se você mudar algo no Figma, exporte de novo. Cada exportação gera um arquivo novo e independente.

### O que vem do Figma

- Páginas, frames, grupos, seções e fatias.
- Formas, vetores e operações booleanas.
- Textos, com estilos diferentes em trechos do mesmo texto.
- Imagens, gradientes, sombras, desfoques, máscaras e modos de mesclagem.
- Auto layout (linha, coluna, quebra e grade), restrições e grades de layout.
- Componentes, variantes, propriedades de texto e booleanas, e instâncias com os seus ajustes.
- Estilos de cor, texto e efeito.
- Variáveis com modos, ligadas a cor, tamanho, espaçamento, texto e visibilidade.
- Protótipo: conexões, overlays, transições, fluxos e ações de variável.

Os componentes que as instâncias usam vêm junto mesmo quando estão em outra página ou numa biblioteca. Nesse caso, eles ficam numa página nova chamada "Componentes usados".

### O que muda ou fica de fora

- **Viram vetores**, com o mesmo contorno:
  - arcos de elipse;
  - estrelas e polígonos com cantos arredondados;
  - retângulos com cantos diferentes.
- **Frames com cantos diferentes** usam o maior raio.
- **Gradientes angulares e losango** viram radiais.
- **Camadas espelhadas** perdem o espelhamento, exceto os vetores.
- **Textos** usam uma única altura de linha.
- **Ficam de fora:**
  - comentários, que a API de plugins não lê;
  - propriedades de troca de instância (fica a instância atual);
  - ações condicionais;
  - efeitos de ruído, textura e vidro;
  - vídeos.
- **Fontes:** o IOD usa as fontes instaladas no computador. Instale as fontes do projeto (por exemplo, Poppins) para o texto ficar igual. Sem elas, o IOD usa uma fonte parecida.
