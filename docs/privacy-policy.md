# Seixo: Política de privacidade

**Última atualização: 12 de dezembro de 2026**

> Este ficheiro é a fonte de revisão. A versão publicada (com páginas também
> em inglês e espanhol) vive no repositório público separado
> `Xeixos-corp/Seixo-Legal` (GitHub Pages). As quatro versões são geradas
> a partir do mesmo texto, para não se desencontrarem.

Esta política descreve, de forma exata e verificável em relação ao código-fonte real da app, que dados a app Seixo recolhe, quem mais tem acesso a eles, durante quanto tempo, e como podes pedir a sua eliminação.

Responsável pelo tratamento de dados: Bruno, developer individual da app Seixo. Contacto: **seixo.app@proton.me**.

## Em resumo

- Não pedimos número de telefone, nome, email nem acesso aos teus contactos. Se quiseres, podes mostrar um nome e uma fotografia a quem escolheres: vão cifrados e o servidor não os vê.
- O servidor nunca consegue ler as tuas mensagens nem ouvir as tuas chamadas: são cifradas no teu telemóvel antes de saírem. As únicas excepções são uma mensagem que alguém denuncie (quem a recebeu escolhe mostrá-la), e o que escreveres à nossa conta automática de demonstração.
- **A partir da versão 2.0, entre duas pessoas que já a tenham, o servidor deixa de saber quem envia cada mensagem e quem fala com quem.** Continua a saber a quem se destina cada mensagem e quando. Explicamos abaixo o que isto protege e o que não protege.
- Quase tudo o que o servidor guarda apaga-se sozinho: dizemos abaixo quando. Nas cópias diárias da base de dados, o que foi apagado ainda pode ficar até 7 dias.
- Não usamos publicidade, análise nem rastreio de terceiros.

## O que o servidor guarda

**Sobre a tua conta:**

- **Um identificador aleatório**, criado quando abres a app pela primeira vez. Não está ligado a nenhum dado teu.
- **A tua chave pública de identidade e chaves públicas temporárias** (protocolo Signal), para outras pessoas poderem iniciar conversas cifradas contigo. As chaves privadas nunca saem do teu telemóvel.
- **A data do último uso** (só o dia, nunca a hora) para podermos apagar contas abandonadas.
- **A lista de pessoas que bloqueaste**, visível só para ti. Continua no servidor por causa das pessoas que ainda usam uma versão anterior à 2.0. Com quem já usa a 2.0, o bloqueio é feito pelo teu telemóvel (ver «Sobre a tua caixa de correio»).
- **A tua caixa de correio** (a partir da versão 2.0): que é tua, e uma impressão irreversível (hash) da tua chave de acesso. Ver «Sobre a tua caixa de correio».
- **Um token de notificações** do teu telemóvel e os textos genéricos que o teu telemóvel escolheu mostrar (por exemplo, «Tens uma mensagem nova.»). Nunca incluem o conteúdo nem quem enviou.
- **Um token de chamadas** do teu telemóvel, diferente do anterior, que permite fazê-lo tocar quando alguém te liga (ver «Sobre as chamadas de voz»). No iPhone é um token da Apple; no Android, um token do Firebase da Google. Por isso o servidor fica a saber se a tua conta usa iPhone ou Android.

**Sobre as tuas conversas:**

A versão 2.0 muda a forma como as mensagens chegam, mas só entre pessoas que já a tenham. A app escolhe o caminho pessoa a pessoa, por isso o que o servidor fica a saber depende de quem está do outro lado.

- **Que conversas existem e quem pertence a cada uma** e, nos grupos, quem é o dono, para as conversas que passam pelo servidor: as que começaram antes da versão 2.0, as que têm alguém com uma versão anterior, e todos os grupos. **Uma conversa a dois começada entre duas apps 2.0 não existe no servidor**: existe só nos dois telemóveis. Numa versão seguinte, também as outras conversas e os grupos deixarão de lá estar.
- **As mensagens, sempre cifradas.** O servidor nunca vê o conteúdo, a não ser que alguém denuncie essa mensagem (ver «Denúncias»). O resto depende do caminho:
  - **Com quem já usa a versão 2.0**, cada mensagem vai para a caixa de correio dessa pessoa. O servidor vê a quem se destina, a hora exata, o tamanho e se deve gerar notificação. **Não vê de que conversa é, nem quem a enviou** (ver a seguir). Num grupo, cada membro recebe a sua própria cópia na sua caixa. A mensagem sai do servidor assim que o telemóvel de quem a recebe a vai buscar, ou quando acaba o temporizador, o que acontecer primeiro.
  - **Com quem ainda usa uma versão anterior**, como antes: o servidor vê a conversa a que a mensagem pertence, a hora exata, o tamanho e se deve gerar notificação.
- **Quem enviou:**
  - **Pelo caminho da versão 2.0, o servidor não fica a saber quem enviou cada mensagem.** A mensagem é entregue sem sessão iniciada, e o nome de quem a enviou vai fechado lá dentro, cifrado: só o telemóvel de quem a recebe o abre e o confirma. Há uma excepção: **a primeira mensagem a alguém com quem ainda não falaste vai identificada**, porque ainda não tens a chave de acesso dessa pessoa; a partir da resposta dela, deixa de ir. O mesmo acontece, uma vez, quando essa pessoa muda de chave.
  - **E há um limite, que dizemos por inteiro:** os registos do alojamento guardam o endereço IP de cada pedido, incluindo os do teu telemóvel com a sessão iniciada. Quem operasse o servidor **em tempo real** poderia tentar ligar uma entrega ao teu endereço IP e à hora. O que a 2.0 protege é a base de dados, as cópias de segurança e tudo o que fica guardado; não torna o servidor cego ao tráfego no momento em que passa. Com uma VPN ou Tor, essa ligação fica mais difícil.
  - **Pelo caminho antigo**, como antes: numa conversa a dois, quem enviou **não fica guardado na nossa base de dados**, mas o servidor sabe quem és no momento em que envias, e os registos do alojamento guardam que a tua conta enviou algo àquela hora. **Num grupo em que alguém ainda use uma versão anterior**, o servidor consegue ver quem enviou cada mensagem enquanto ela existir, porque quem a recebe precisa de saber com que chave a decifrar.
- **Os nomes e as fotografias dos grupos, e os nomes que dás aos contactos,** nunca chegam ao servidor em texto legível. A fotografia de um grupo é escolhida por quem o criou e vai cifrada e em silêncio para os membros, como o nome.
- **O teu perfil, se o criares.** Um nome e uma fotografia, opcionais, que por omissão ninguém vê. Escolhes quem os vê: todos os teus contactos (as pessoas com quem tens uma conversa a dois) ou só alguns. Vão dentro de uma mensagem cifrada e silenciosa, na conversa a dois com cada pessoa escolhida: o servidor vê uma mensagem como outra qualquer e não o nome nem a fotografia. Se tirares alguém, a app envia-lhe da mesma forma uma ordem para apagar o teu perfil do telemóvel dessa pessoa. Nos grupos, quem não é teu contacto não vê o teu perfil, e nunca é enviado à conta de demonstração. A fotografia é refeita no teu telemóvel em tamanho pequeno, sem a localização nem os outros dados da original.
- **Uma mensagem encaminhada** é enviada de novo, como nova, cifrada para a conversa de destino. Leva só a marca «Encaminhada»: não leva de onde veio nem quem a escreveu primeiro, e o servidor não consegue ligar as duas mensagens.

**Sobre a tua caixa de correio (versão 2.0):**

- **É onde ficam à espera as mensagens que te enviam**, até o teu telemóvel as ir buscar. Cada uma é apagada assim que o teu telemóvel a recebe.
- **A chave de acesso.** Para deixar uma mensagem na tua caixa sem dizer quem é, é preciso apresentar a tua chave de acesso: um número aleatório feito no teu telemóvel. A app entrega-a às pessoas com quem falas, sempre dentro de mensagens cifradas, e nos convites que crias. O servidor guarda só uma impressão irreversível dela, para a conferir.
- **Quando bloqueias alguém, a chave muda.** A app faz uma chave nova e envia-a, em silêncio e cifrada, aos teus outros contactos. Quem bloqueaste fica com a antiga, que deixa de servir: só te consegue escrever identificado, e o teu telemóvel deita fora o que essa pessoa enviar, sem o mostrar. Num grupo em comum, as mensagens que lhe chegam de ti não levam a chave nova. A chave também muda quando restauras uma cópia de segurança num telemóvel novo.
- **O certificado de remetente.** Para que quem recebe saiba que uma mensagem é mesmo tua, o teu telemóvel pede ao servidor, mais ou menos uma vez por dia, um certificado que diz «esta conta tem esta chave de identidade», válido por 24 horas. O servidor fica a saber que a tua conta pediu um, e quando; não sabe para quem o vais usar. O certificado vai cifrado dentro de cada mensagem.
- **Silenciar uma conversa.** Até aqui, silenciar ficava marcado no servidor, que deixava de te enviar notificações dessa conversa. Com a caixa de correio, o servidor já não sabe de que conversa é cada mensagem. Por isso, quando silencias uma conversa, a app pede às outras pessoas dela, numa mensagem cifrada e silenciosa, que te enviem dali sem notificação. Nas conversas que ainda passam pelo servidor, a marca continua lá, como antes.
- **Quantas entregas recebes por minuto.** Para impedir que alguém encha a tua caixa, o servidor conta as entregas a cada caixa, minuto a minuto, e apaga essa contagem dois minutos depois.

**Sobre os convites:**

- **Quando crias um convite**, o servidor guarda que a tua conta o criou, quando, e quando expira (7 dias depois). Do código do convite guarda só uma impressão irreversível (hash): o código em si nunca lá chega quando o crias.
- **A partir da versão 2.0, o link leva também a tua chave de acesso**, depois do código, para que a primeira mensagem de quem o usar já não tenha de ir identificada. A app de quem usa o convite envia ao servidor só o código, nunca a chave.
- **Quando alguém o usa**, o servidor guarda que foi usado e quando, **mas não quem o usou**. A conversa que se abre a seguir fica no servidor como qualquer outra.
- **Os convites usados ou expirados são apagados** um dia depois.
- **Totais por dia.** Contamos, por dia e só em totais, quantos convites são criados, quantas vezes a página de um convite é aberta e quantos são aceites, para sabermos se os convites funcionam. Sem conta, sem convite e sem hora. Para a contagem das aberturas, a página avisa o nosso servidor de que foi aberta: esse aviso não leva o código, nem cookies, nem identificadores, mas, como qualquer pedido, fica nos registos do alojamento com o endereço IP de quem abriu a página.
- **O link** aponta para uma página nossa alojada no GitHub. O código vai na parte do link depois de «#», que o navegador nunca envia a nenhum servidor: o GitHub vê que alguém abriu a página (com o IP, como em qualquer site), mas não vê o convite. A página não tem rastreio nem cookies.

**Sobre o distintivo de Pioneiro (versão 2.1):**

- **O que é.** Uma pequena pedra ao lado do nome de quem ajuda a comunidade do Seixo a crescer. Quem a recebe é escolhido por nós, e não por pedido nem por pagamento.
- **O que o servidor guarda.** Uma única lista, igual para todos, assinada por nós com uma chave que não está no servidor. A lista não tem os IDs: tem uma impressão irreversível (hash) de cada um, e diz quantos pioneiros há, mas não quem são. A tua app descarrega a lista inteira de tempos a tempos e confere a assinatura; por isso o servidor não fica a saber de quem é que a tua app quer saber.
- **O limite, dito com franqueza.** Quem tem acesso à base de dados do Seixo tem todos os IDs, e por isso pode calcular a impressão de cada um e ver quem está na lista. Na prática somos nós, que escolhemos os pioneiros.
- **Quem o vê.** Quem tem o teu ID numa conversa contigo, ou num grupo em comum, vê a pedra ao lado do teu nome. Se não quiseres o distintivo, escreve-nos e retiramo-lo.

**Sobre as chamadas de voz:**

- **O som é cifrado ponta a ponta** no teu telemóvel, com chaves combinadas dentro da conversa cifrada pelo protocolo Signal. Ninguém pelo caminho o consegue ouvir, nem nós.
- **Ligar, atender e desligar viajam como mensagens cifradas comuns.** O servidor guarda-as como qualquer outra mensagem e não as distingue: não sabe se a chamada foi atendida nem quanto durou.
- **Para o telefone tocar com a app fechada**, o servidor pede à Apple (num iPhone) ou à Google, através do Firebase (num Android), que acorde o telemóvel de quem recebe. O que o servidor fica a saber depende do caminho:
  - **Com quem já usa a versão 2.0**, o teu telemóvel faz o pedido sem sessão iniciada, com a chave de acesso dessa pessoa. **O servidor sabe que alguém pediu para fazer tocar aquela conta, e quando, mas não quem.** Só é possível fazer tocar alguém de quem tens a chave de acesso, e quem te bloqueou já mudou de chave.
  - **Com quem ainda usa uma versão anterior**, como antes: **o servidor sabe que a tua conta pediu para fazer tocar o telemóvel de outra conta, e quando**. Só é possível fazer tocar alguém com quem já tens uma conversa a dois e que não te bloqueou.
  - Em ambos os casos, isto não fica na nossa base de dados, mas o pedido fica nos registos do alojamento, como qualquer outro, com o endereço IP de onde vem. A notificação que vai para a Apple ou para a Google leva apenas um número aleatório da chamada: nem o teu nome, nem o teu ID, nem a conversa.
- **Se desistires antes de te atenderem**, o teu telemóvel pede ao servidor que o outro telemóvel pare de tocar: o servidor envia-lhe um segundo aviso, pela Google (Android) ou pela Apple (iPhone, a partir da versão 1.22), só com o número aleatório da chamada. Com a app fechada ou o telemóvel bloqueado, só assim ele sabe que tem de parar. Por isso, nesse caso, **o servidor fica também a saber que aquela chamada deixou de tocar sem ser atendida**. Como o pedido anterior, não fica na nossa base de dados, só nos registos do alojamento.
- **O som passa sempre por um servidor de retransmissão da Cloudflare**, mesmo entre contactos, para que a outra pessoa nunca fique a saber o teu endereço IP. A Cloudflare vê os endereços IP dos dois lados, a hora, a duração e a quantidade de dados da chamada, mas não o som, que vai cifrado.
- **Se aceitas chamadas em cada conversa.** O teu telemóvel só toca para quem já tem conversa contigo (escreveste-lhe pelo menos uma vez, ou foste tu a começar a conversa). Como uma chamada com a app fechada chega por uma notificação que o telemóvel mostra antes de a app poder decidir, é o servidor que tem de saber se te pode fazer tocar: guarda, para cada conversa, se já participaste nela. Nunca o que escreveste.
- **As chamadas não ficam no histórico da app Telefone**, nem no iPhone (que o sincroniza com o iCloud) nem no Android. Na conversa fica uma linha («Chamada de voz · 3:12»), só nos vossos telemóveis, que desaparece com o temporizador da conversa.
- **No Android, uma chamada a tocar aparece por cima do ecrã bloqueado**, como uma chamada normal, para poderes atender sem desbloquear. Só o ecrã da chamada fica visível: o resto da app continua escondido até desbloqueares, e deixa de aparecer por cima do bloqueio quando a chamada acaba.

**Sobre as fotografias e os ficheiros que envias:**

- **Cada fotografia é cifrada no teu telemóvel** com uma chave feita só para ela. A chave viaja dentro da mensagem cifrada: o servidor nunca a tem e não consegue abrir o ficheiro.
- **Como se chama o ficheiro no servidor.** Para quem ainda usa uma versão anterior, o ficheiro tem o nome da mensagem a que pertence. Para quem já usa a 2.0, tem um nome aleatório, com a hora a que deve ser apagado, e é enviado antes da mensagem; o nome viaja dentro da mensagem cifrada. Assim, o servidor não consegue ligar o ficheiro a uma conversa. Qualquer conta pode descarregar um ficheiro destes se souber o nome, que é impossível de adivinhar, e o que descarrega está cifrado.
- **Quantos ficheiros envias por minuto.** No caminho da 2.0, o servidor conta os ficheiros que cada conta envia, minuto a minuto, para que ninguém possa encher o armazenamento, e apaga essa contagem dois minutos depois. (O envio em si, com a tua conta, já fica nos registos do alojamento, como sempre.)
- **Do ficheiro, o servidor vê:** o tamanho (arredondado para cima, para não revelar o tamanho real da fotografia), quando foi guardado e **quando foi descarregado** pela última vez. Esta última informação é quase um aviso de leitura: diz, aproximadamente, quando a outra pessoa recebeu a fotografia. Não a conseguimos impedir, porque é escrita pelo serviço de armazenamento; existe apenas enquanto o ficheiro existir.
- **Na base de dados, não fica registado quem enviou o ficheiro.** O serviço de armazenamento tenta guardá-lo; nós apagamo-lo antes de ser gravado. (Os registos do alojamento, como para as mensagens, registam o envio.)
- **Antes de sair do telemóvel, a fotografia é refeita** sem a localização, o modelo do telemóvel, a data e os outros dados que as fotografias costumam trazer. A app verifica o resultado e **recusa enviar** se algum desses dados tiver ficado.
- **Um GIF** da galeria não pode ser refeito sem perder a animação, por isso é **limpo bloco a bloco**: ficam as imagens, o tempo entre elas e a repetição, e saem os comentários e os blocos de dados (como o XMP) onde um programa de edição pode ter escrito quem o fez, quando ou onde. Depois vai cifrado como uma fotografia.
- **Os stickers que crias** a partir de uma fotografia são refeitos em PNG (para manter o fundo transparente), sem os blocos de texto, data ou EXIF, e ficam guardados **só no teu telemóvel**. Quando os envias vão cifrados como uma fotografia: o servidor não distingue um sticker de uma fotografia. Apagam-se com a conta.
- **Um ficheiro (um PDF, um Word, um Excel, até 10 MB) é cifrado e guardado da mesma forma.** O nome e o tipo do ficheiro viajam só dentro da mensagem cifrada: o servidor vê apenas o tamanho arredondado, como numa fotografia.
- **Pré-visualização de links.** Quando escreves uma mensagem com um link, **o teu telemóvel** vai à página buscar o título, uma descrição curta e uma imagem pequena, e envia-os cifrados dentro da mensagem. O site vê esse pedido, com o teu endereço IP, como se tivesses aberto o link. **Quem recebe não contacta o site** (o site não fica a saber se, quando nem de onde a mensagem foi lida) e **o servidor nunca vê o link**. Podes tirar a pré-visualização antes de enviar, ou desligá-la em Definições, «Pré-visualizar links».
- **Uma localização que envies** (no clipe, «Enviar a minha localização») vai só dentro da mensagem cifrada, uma vez, quando a escolhes enviar. O servidor nunca a vê. A app não acompanha por onde andas e não lê a localização em segundo plano.
- **Um ficheiro não é limpo.** Ao contrário de uma fotografia, a app não o consegue refazer, e um documento pode levar escondidos o nome de quem o escreveu, o nome do computador, datas, versões anteriores, comentários ou fotografias com localização. Tudo isso vai cifrado e só quem recebe o pode ler, mas vai. A app avisa disto antes de cada envio.

**Só se criares uma cópia de segurança:**

- **Um endereço e uma palavra-passe derivados das tuas 12 palavras de recuperação**, para poderes voltar à mesma conta noutro telemóvel. O endereço termina em `@seixo.invalid`: não é um email real, não recebe correio e não revela nada sobre ti. A palavra-passe é guardada em forma irreversível.
- **O ficheiro da cópia não fica connosco.** Fica onde tu o guardares, e só abre com as tuas 12 palavras, que nunca recebemos.

## Endereços IP

Como qualquer serviço na internet, o servidor vê o endereço IP de onde te ligas. Há dois sítios onde isso aparece, e só podemos agir sobre um deles.

**Na nossa base de dados**, onde temos poder para agir:

- O serviço de autenticação regista o IP e o tipo de dispositivo em cada sessão. **Apagamos esses dois campos a cada minuto.**
- O registo de auditoria da autenticação é apagado ao fim de **uma hora**.

**Nos registos do alojamento**, onde não temos. Antes de um pedido chegar ao nosso código, a camada de entrada do fornecedor regista-o. Esse registo guarda:

- o endereço IP;
- o país, a cidade e o código postal aproximados de onde te ligas;
- o teu fornecedor de acesso à internet;
- uma impressão digital técnica do dispositivo: a forma como o teu telemóvel negoceia a ligação cifrada, que não é um identificador teu, mas distingue aparelhos;
- o que foi pedido, por exemplo que a conta enviou uma mensagem ou de que conversa foi buscar mensagens, mas nunca o conteúdo, que vai cifrado;
- e, na maioria dos pedidos, o identificador da conta que o fez. As entregas seladas da versão 2.0 e os pedidos para fazer tocar um contacto na 2.0 não o levam: vão sem sessão iniciada.

Não escrevemos esse registo nem lhe podemos tocar. Fica guardado pelo fornecedor do alojamento, segundo as regras dele, que nós não controlamos. Dizemo-lo por inteiro porque, enquanto existe, há no alojamento uma ligação possível entre uma conta, um sítio e a sua actividade, e essa é exactamente a informação que o resto desta política se esforça por não criar.

A app não esconde o teu IP. Se isso for importante para ti, usa uma VPN ou Tor.

**Ver o que o alojamento vê.** Em Definições, «O que o servidor sabe», um botão mostra-te o endereço IP com que o teu pedido chega ao servidor naquele momento. Quem responde é uma função nossa, que se limita a devolver-te o endereço que chegou com o pedido: não guarda nada, não regista nada e não pergunta a nenhum serviço externo onde fica o teu IP. O país, a cidade e o fornecedor ficam na camada de entrada do alojamento e não chegam a essa função, por isso o botão não os mostra. Só corre quando carregas no botão. O próprio pedido fica nos registos do alojamento, como qualquer outro.

**Novidades.** As novidades do Seixo aparecem numa conversa própria, **«Seixo»**, com um selo azul, no topo da lista de conversas. Não é uma conta: ninguém te escreve dali, não se pode responder e não gera notificações. A app vai buscar as novidades ao servidor e esse pedido vai **sem a identificação da tua conta**: a lista é pública e igual para toda a gente, e os registos do alojamento ficam só com o IP, não com a conta. Que novidades já leste fica guardado só no teu telemóvel. Não temos estatísticas sobre isso.

## Permissões do telemóvel

- **Câmara**: para ler o código QR de um contacto, para tirares fotografias que decides enviar e para a fotografia do teu perfil ou de um grupo teu, se a quiseres. Um código QR é lido no telemóvel e nunca é enviado nem guardado; uma fotografia só sai se a enviares, cifrada.
- **Fotografias**: nenhum acesso à tua galeria. Quando escolhes uma fotografia para enviar, é o próprio sistema do telemóvel (iPhone ou Android) que te mostra a galeria e entrega à app apenas a que escolheste.
- **Ficheiros**: nenhum acesso aos teus ficheiros. Quando escolhes um para enviar, é o próprio sistema do telemóvel que te mostra os ficheiros e entrega à app apenas o que escolheste.
- **Localização**: só «durante a utilização», e só quando escolhes enviar a tua localização a uma conversa. É lida uma vez, nesse momento, e vai cifrada. Nunca em segundo plano.
- **Microfone**: só para gravares mensagens de voz, quando carregas no botão, e durante as chamadas de voz. A tua voz é cifrada no telemóvel antes de sair.
- **Face ID ou impressão digital**: só para desbloquear a app, se ativares o bloqueio. É tratado pelo próprio sistema do telemóvel; nada sai do aparelho.
- **Notificações**: para saberes que chegou uma mensagem e, no Android, para mostrar uma chamada a tocar em ecrã inteiro.

## O que não recolhemos

Número de telefone, nome (o do teu perfil, se o criares, vai cifrado e não o conseguimos ler), email real (exceto se nos escreveres para suporte), lista de contactos do telemóvel, localização (a que envias numa conversa vai cifrada e não a conseguimos ler), fotografias e identificadores de publicidade. Não usamos nenhum SDK de análise, rastreio ou publicidade.

## Durante quanto tempo guardamos os dados

- **Mensagens**: apagadas do servidor quando acaba o temporizador que escolheres (entre 30 segundos e 1 semana, para a conversa ou só para uma mensagem), mesmo que ninguém abra a app. Na caixa de correio (versão 2.0), saem mais cedo: assim que o telemóvel de quem as recebe as vai buscar.
- **Contagens por minuto** (entregas a cada caixa de correio e ficheiros enviados por cada conta): **2 minutos**.
- **Mensagens de voz**: no servidor, no máximo **24 horas**, ou menos se o temporizador for mais curto. Quem não abrir a app nesse prazo não as recebe.
- **Fotografias e ficheiros**: no servidor, no máximo **24 horas**, ou menos se o temporizador for mais curto, e são apagadas cerca de um minuto depois do fim do temporizador da mensagem a que pertencem. Quem não abrir a app nesse prazo não as recebe. No telemóvel de quem as recebe, duram o tempo que o temporizador da conversa indicar. Um ficheiro pode ser guardado ou aberto noutra app por quem o recebe, e aí já não depende do temporizador.
- **Conversas**: uma conversa que nunca chegou a ter uma mensagem é apagada ao fim de **7 dias**. Uma conversa que já foi usada fica no servidor enquanto existirem as contas de quem a tem (mesmo depois de todas as mensagens terem expirado), para não desaparecer só por ter estado em silêncio.
- **Chaves temporárias nunca usadas**: 30 dias.
- **Contas**: apagadas ao fim de **6 meses sem abrires a app**, com tudo o que lhes pertence. Uma cópia de segurança dessa conta deixa de funcionar.
- **Lista de bloqueados, tokens de notificações e de chamadas, caixa de correio e impressão da chave de acesso, e credenciais da cópia de segurança**: enquanto a conta existir.
- **Denúncias**: 90 dias. A marca de conta suspensa ou expulsa: enquanto a conta existir.
- **Endereços IP**: ver a secção acima.
- **Cópias da base de dados**: o nosso fornecedor de alojamento, a Supabase, faz todos os dias uma cópia da base de dados e guarda cada uma durante **7 dias**, para podermos repor o serviço se os dados se perderem. Por isso, o que é apagado do servidor, por ti ou por um dos prazos acima, ainda pode existir nessas cópias até 7 dias depois. As mensagens continuam lá cifradas, e o conteúdo das denúncias está como está na base de dados, legível por nós. Os ficheiros enviados (fotografias, voz e documentos) não entram nas cópias. Só as usamos para repor o serviço. Se isso acontecer, volta o que existia no dia da cópia: as mensagens fora de prazo são apagadas de novo automaticamente, mas uma conta eliminada depois desse dia pode reaparecer no servidor. Nesse caso avisamos nas novidades do Seixo, e podes escrever-nos para a apagarmos outra vez.

## Quem mais tem acesso aos teus dados

- **As pessoas da conversa**: só elas conseguem decifrar o conteúdo, nos telemóveis delas.
- **Supabase Inc.**, que aloja a base de dados, o servidor e os ficheiros cifrados das fotografias e dos ficheiros enviados na União Europeia (Paris). Tem acesso aos dados descritos acima e ao conteúdo cifrado, que não consegue ler, bem como ao conteúdo das mensagens denunciadas. É uma empresa norte-americana: os servidores estão na Europa, mas a empresa que os opera está sujeita à lei dos Estados Unidos, e um pedido legal feito lá pode alcançá-la. O que existiria para entregar é exactamente o que está descrito nesta política: texto cifrado que ninguém fora da conversa consegue abrir, e metadados mínimos que se apagam sozinhos nos prazos indicados acima.
- **Expo (650 Industries, Inc.), e Apple (iPhone) ou Google (Android, através do Firebase Cloud Messaging)**, que encaminham as notificações até ao teu telemóvel. Recebem o token e o texto genérico da notificação: nunca o conteúdo nem o remetente. As notificações de chamada vão diretamente do nosso servidor para a Apple ou para a Google, com o token de chamadas e um número aleatório da chamada.
- **Cloudflare, Inc.**, que retransmite o som das chamadas de voz. Vê os endereços IP dos dois lados, a hora, a duração e a quantidade de dados de cada chamada, mas não o som, que vai cifrado ponta a ponta. Como a Supabase, é uma empresa norte-americana.
- **Proton AG**, só se nos escreveres para seixo.app@proton.me.
- **Resend (Resend, Inc.)**, que envia ao programador o email de aviso de cada denúncia. Esse email diz apenas que chegou uma denúncia, quantas pessoas denunciaram a conta e se ela está suspensa: nunca o texto denunciado nem identificadores.
- **Ninguém mais.** Não vendemos, alugamos nem partilhamos dados com publicidade, redes sociais ou quaisquer outros terceiros.

## Denúncias

Podes denunciar uma mensagem ou uma pessoa. É a **única forma de o conteúdo de uma mensagem chegar ao servidor em texto legível** (fora o que se escreve à conta de demonstração, mais abaixo), e só acontece porque quem a recebeu decide mostrá-la.

- **Uma denúncia guarda:** quem denunciou, a conta denunciada, a conversa (se ela existir no servidor; uma conversa a dois que só existe nos telemóveis é denunciada sem conversa), e a mensagem denunciada: o texto, ou a própria fotografia ou mensagem de voz, que quem denuncia escolhe enviar. De um ficheiro denunciado, só segue o nome: o ficheiro em si não é enviado. De uma localização denunciada, não segue a localização. **Denunciar um perfil** envia o nome e a fotografia que essa pessoa te mostra. **Denunciar a fotografia de um grupo** envia essa fotografia, e a conta denunciada é a de quem criou o grupo. Numa conversa a dois, isto revela também quem enviou essa mensagem, algo que o servidor normalmente não guarda.
- **Quem a vê:** só o programador, numa página a que se chega pela ligação do email de aviso. O email em si diz apenas que chegou uma denúncia: nunca o conteúdo nem os identificadores. Uma fotografia ou mensagem de voz denunciada fica num espaço privado do servidor, e a página só a mostra através de uma ligação que expira em 10 minutos.
- **Durante quanto tempo:** a denúncia é apagada **90 dias** depois de ser feita.
- **Quem pode ser denunciado.** Numa conversa que passa pelo servidor, só alguém dessa conversa. Numa conversa que só existe nos telemóveis, o servidor já não consegue confirmar que as duas pessoas falaram, porque deixou de o saber: aceita a denúncia se as duas contas usarem a versão 2.0. Continuam a valer o limite de 20 denúncias por dia e a leitura de cada denúncia por uma pessoa.
- **O que pode acontecer à conta denunciada:** se três pessoas diferentes a denunciarem, fica suspensa automaticamente até ser analisada. Se a denúncia se confirmar, a conta é expulsa. Uma conta suspensa ou expulsa fica marcada no servidor enquanto existir, e é a única que consegue ver essa marca.

## Conta de demonstração

Existe uma conta automática de demonstração, para que a app possa ser experimentada num só telemóvel: é usada sobretudo pela equipa de revisão da App Store. Desde a versão 1.14 a app oferece-a, num cartão na lista de conversas, a quem ainda não tem nenhuma conversa: só lhe escreves se escolheres experimentá-la.

- **É nossa, e o servidor faz de telemóvel dela.** Por isso, ao contrário de qualquer outra conversa, **o que escreves à conta de demonstração é decifrado pelo nosso servidor**: ele é a outra ponta da conversa. Lê cada mensagem só para responder, com mensagens de exemplo sempre iguais (uma delas com linguagem ofensiva, para mostrar o filtro), e não guarda nem regista o que leu.
- **Chamadas à conta de demonstração:** ela atende e devolve-te a tua própria voz, para experimentares uma chamada só com um telemóvel. Para isso, o som passa pelo servidor de chamadas da Cloudflare (SFU), que o decifra para o enviar de volta: **nesta chamada, e só nesta, a voz não vai cifrada de ponta a ponta**. Nada é gravado.
- **O que guarda:** as chaves da própria conta e, de cada pessoa que lhe escreve, o ID, a sessão cifrada com ela, se já recebeu as mensagens de exemplo e o perfil da conta, e quantas respostas recebeu nesse dia.
- **Tem um perfil próprio**, «Seixo Demo», com uma fotografia de exemplo, que envia a quem lhe escreve, para se ver como aparece um perfil recebido. O teu perfil nunca lhe é enviado.
- **Nenhuma outra conversa** passa por este código.
- **Na versão 2.0, a conta de demonstração não tem caixa de correio**: a conversa com ela continua a passar pelo servidor como antes, e o servidor sabe quem lhe escreve, porque é ele quem lê.

## Os teus direitos

- **Eliminar a tua conta e todos os dados**: a qualquer momento, em Definições → «Eliminar conta e todos os dados». Apaga do servidor a tua identidade, chaves, participação em conversas, lista de bloqueados, tokens de notificações e de chamadas, a tua caixa de correio com o que lá estiver à espera, e credenciais da cópia de segurança, e limpa os dados do teu telemóvel. As mensagens que já enviaste continuam cifradas até o temporizador as apagar, e qualquer cópia de segurança que tenhas guardado deixa de funcionar. Nas cópias diárias da base de dados, os teus dados ainda podem ficar até 7 dias.
- **Aceder, corrigir ou pedir uma cópia dos teus dados**: escreve para seixo.app@proton.me. Como não sabemos quem és, podemos pedir-te o ID que aparece na app para encontrar os dados.
- Se estiveres na União Europeia, estes direitos correspondem aos direitos de acesso, retificação, apagamento e portabilidade previstos no RGPD.

## Segurança

As mensagens são cifradas ponta-a-ponta com o protocolo Signal (PQXDH e Double Ratchet), através da biblioteca oficial `libsignal`. A partir da versão 2.0, entre quem já a tem, são também entregues com remetente selado («sealed sender», o mesmo mecanismo do Signal): o nome de quem envia vai cifrado dentro da mensagem, e quem recebe confirma-o com um certificado assinado por uma chave nossa, cuja parte pública vem dentro da app. As tuas chaves ficam cifradas no telemóvel, protegidas pelo Keychain (iOS) ou Keystore (Android), e as chaves temporárias de sessão são renovadas a cada 2 dias. No iPhone, a chave que as protege só fica disponível depois de desbloqueares o telemóvel uma vez desde que o ligaste, e nunca sai dele: é o que permite atender uma chamada com o ecrã bloqueado. As chamadas de voz são cifradas com DTLS-SRTP, com as chaves combinadas dentro da sessão Signal. Isto não é uma garantia absoluta: nenhuma app te protege se o teu próprio telemóvel estiver comprometido, ou se alguém fotografar o ecrã com outro aparelho.

## Menores de idade

A app é só para maiores de **18 anos**, como dizem os termos de utilização. Não pedimos, conscientemente, dados de menores de idade. Não temos um mecanismo de verificação de idade.

## Alterações a esta política

Se esta política mudar de forma significativa, isso será refletido nesta página com a data de atualização revista.

## Contacto

Dúvidas, pedidos relacionados com os teus dados, ou denúncias: **seixo.app@proton.me**
