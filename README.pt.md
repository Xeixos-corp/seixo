<div align="center">

<img src="docs/images/logo.png" width="96" alt="Logótipo do Seixo" />

# Seixo

**Mensagens cifradas sem número de telefone, sem email e sem nome.**

Português · [English](README.md)

[App Store](https://apps.apple.com/app/id6799254811) · [Android (APK)](https://github.com/Xeixos-corp/seixo/releases/latest) · [Política de privacidade](https://xeixos-corp.github.io/Seixo-Legal/) · [Perguntas frequentes](https://xeixos-corp.github.io/Seixo-Legal/faq.html) · [Para programadores](docs/development.md)

</div>

---

O Seixo é uma app de mensagens para iPhone e Android. Abres a app, ela dá-te um ID aleatório, e
essa é a tua conta: nada para preencher, nada que leve até ti. As tuas mensagens são cifradas no
teu telemóvel com o protocolo Signal antes de saírem, e desaparecem ao fim do tempo que
escolheres.

- **Sem número de telefone, sem email, sem palavra-passe.** Uma conta é um ID aleatório criado no
  teu telemóvel. Começas uma conversa enviando um link de convite, ou dando o teu ID.
- **Cifra de ponta a ponta, com o protocolo Signal.** Mensagens, fotografias, ficheiros,
  mensagens de voz e chamadas são cifradas no teu telemóvel através da biblioteca oficial
  `libsignal`. O servidor só guarda o que não consegue ler.
- **Mensagens que desaparecem.** De 30 segundos a uma semana, dos dois telemóveis e do
  servidor, mesmo que ninguém abra a app.
- **O servidor sabe o mínimo, e diz o quê.** A política de privacidade explica, campo a campo, o
  que fica guardado e durante quanto tempo. Na app, qualquer mensagem te pode mostrar
  exatamente o que o servidor tem dela.
- **Código aberto.** A app e o servidor estão todos aqui, sob a licença AGPL-3.0.

## Capturas de ecrã

| | | | |
| :---: | :---: | :---: | :---: |
| <img src="docs/images/pt-01-no-trace.jpg" width="200" alt="Mensagens que não deixam rasto" /> | <img src="docs/images/pt-02-encrypted.jpg" width="200" alt="Cifra de ponta a ponta" /> | <img src="docs/images/pt-03-disappear.jpg" width="200" alt="Mensagens que desaparecem" /> | <img src="docs/images/pt-07-no-phone-number.jpg" width="200" alt="Sem número de telefone nem email" /> |

## O que podes fazer

Texto, fotografias (enviadas sem a localização nem os dados da câmara), ficheiros até 10 MB,
mensagens de voz, chamadas de voz (também com o ecrã bloqueado), a tua localização uma vez,
grupos até 10 pessoas, stickers (os do Seixo e os que crias a partir de uma fotografia), GIFs da
galeria, pré-visualização de links feita só no teu telemóvel, e um perfil opcional com nome e
fotografia que só vê quem escolheres. Há bloqueio da app com Face ID ou código, e um código de
pânico que apaga o Seixo do telemóvel.

## Instalar

**iPhone:** procura "Seixo" na [App Store](https://apps.apple.com/app/id6799254811) (iOS 15.1 ou
mais recente).

**Android:** o Seixo não está na Google Play. No telemóvel, descarrega o `Seixo.apk` da
[versão mais recente](https://github.com/Xeixos-corp/seixo/releases/latest) e abre-o (Android 7
ou mais recente). O Android pede autorização para instalar apps a partir do navegador. Cada
versão mostra a impressão digital (SHA-256) do ficheiro e do certificado de assinatura, para
confirmares que o ficheiro é nosso. Todas as versões são assinadas com o mesmo certificado, por
isso uma atualização instala-se por cima da anterior e mantém a tua conta.

## Privacidade, em resumo

O que o servidor vê, e durante quanto tempo, está na
[política de privacidade](https://xeixos-corp.github.io/Seixo-Legal/). Em resumo: que conversas
existem e que IDs aleatórios pertencem a cada uma, quando foi enviada uma mensagem e o seu
tamanho, nunca o que diz. As mensagens são apagadas do servidor quando acaba o seu tempo. Do que
o Seixo protege, e do que não protege, fala o [modelo de ameaças](docs/threat-model.md) (em
inglês).

## Para programadores

A app é feita com Expo (React Native e TypeScript); a cifra é uma biblioteca em Rust à volta da
`libsignal-protocol` do Signal; o servidor é Supabase (PostgreSQL com segurança por linha, e
Edge Functions). A organização do repositório e como compilar estão em
[docs/development.md](docs/development.md) (em inglês).

## Licença e contacto

O Seixo é software livre, sob a [GNU AGPL-3.0](LICENSE).

Dúvidas, pedidos sobre os teus dados ou uma falha de segurança a reportar:
[seixo.app@proton.me](mailto:seixo.app@proton.me). Reporta falhas de segurança por aí, e não num
"issue" público.
