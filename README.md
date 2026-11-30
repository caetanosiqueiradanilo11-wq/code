# Maximus Leads

CRM multiempresa em português do Brasil, com Next.js, TypeScript e PostgreSQL. Cada ambiente começa sem dados comerciais.

## Executar localmente

Requisitos: Node.js 24 e PostgreSQL 16 ou mais recente. A conta de migração precisa poder criar um papel no banco. Para subir um banco local com Docker:

```sh
docker run --name maximus-db -e POSTGRES_USER=maximus -e POSTGRES_PASSWORD=maximus -e POSTGRES_DB=maximus -p 127.0.0.1:5432:5432 -d postgres:17
cp .env.example .env.local
npm ci
npm run migrate
```

Defina `MAXIMUS_ADMIN_EMAIL` e `MAXIMUS_ADMIN_PASSWORD` no ambiente do terminal, fora do controle de versão. Rode `npm run admin` uma vez e adicione a chave TOTP exibida ao seu autenticador. Rode `npm run dev` e acesse http://localhost:3000. Entre como Admin Maximus, cadastre a primeira empresa e entregue o link de convite ao administrador. Convites são de uso único e expiram em 72 horas.

Use `npm run build` e `npm start` para executar a versão de produção. Configure `APP_ORIGIN` com a origem HTTPS externa efetiva. A infraestrutura deve substituir cabeçalhos de IP dos clientes no proxy confiável. A conta usada pelo servidor deve ser dedicada a este banco. Transações de CRM assumem o papel restrito `maximus_app`; operações de identidade, configuração e roteamento público usam consultas parametrizadas específicas.

## Cadastro de clientes

A aba **Criar conta** envia um código de seis dígitos que vale por 10 minutos. Somente após confirmar o endereço, o cadastro cria um ambiente isolado e abre a sessão. O cadastro pendente pode ser retomado no mesmo navegador ou preenchendo novamente os dados e a senha original. Administradores que já usam autenticador e convites administrativos continuam com o fluxo anterior.

Antes de habilitar o cadastro em produção, aplique as migrações com `npm run migrate` no PostgreSQL. O envio usa o Resend. Verifique no Resend o domínio ou subdomínio do endereço remetente seguindo os registros DNS indicados pelo serviço e configure as variáveis abaixo no servidor.

- `RESEND_API_KEY` — chave do Resend com permissão de envio, guardada como Secret.
- `SIGNUP_EMAIL_FROM` — remetente em domínio verificado, por exemplo `Maximus Prime <cadastro@seudominio.com.br>`.
- `SIGNUP_CODE_SECRET` — segredo aleatório com pelo menos 32 caracteres. Gere com `openssl rand -hex 32`, guarde como Secret e mantenha o valor estável entre implantações.

Os testes de integração usam um servidor HTTP local que recebe os e-mails de teste no formato enviado ao Resend. Para validar a entrega real após configurar o serviço, conclua um cadastro com um endereço que você controla e confira o recebimento e a confirmação na própria tela.

## Primeiro ciclo comercial

1. Entre como administrador da empresa. Em **Captação**, publique um formulário e abra **Testar**. O contato de teste aparece em **Leads** com a etiqueta **Teste** e fica fora do painel.
2. Abra o link público, envie uma solicitação e confira a origem na ficha. Atribua o lead ao vendedor na ficha.
3. Na carteira do vendedor, registre atendimento, agende retorno e registre a venda. Uma nova compra usa uma nova oportunidade no mesmo contato.
4. Em **Vendas**, abra os valores para conferir os registros que compõem os totais. Vendas usam a data de fechamento e recebimentos usam a data do lançamento, líquido de estornos. O saldo representa vendas do período com pagamentos contabilizados até a data final. A conversão usa a coorte de contatos do período e cada contato entra uma vez. Formulários e webhooks contam para vendas de leads captados pela plataforma. Prospecção e entradas sem origem comprovada entram no total do CRM.

## Integrações opcionais

- **Webhook**. Um administrador gera a chave em **Configurações**. Envie um POST para `/api/hook/<empresa>` em JSON. Em `X-Maximus-Timestamp` use segundos Unix. Em `X-Maximus-Signature` use HMAC-SHA256 hexadecimal de `timestamp + "." + corpo bruto`, com a chave gerada. Use uma chave estável por evento. A tolerância de relógio é de cinco minutos.
  - Lead: `{"type":"lead","key":"evento-123","data":{"name":"Contato","email":"contato@example.com","campaign":"Campanha","utm":{"utm_source":"instagram"}}}`.
  - Pagamento ou estorno: `{"type":"payment","key":"<UUID único>","data":{"sale":"<UUID da venda>","amount":30000,"paid":"2026-11-30"}}`. O valor é em centavos, com sinal negativo para estorno.
- **Assistente**. Defina `OPENAI_API_KEY` no servidor para perguntas abertas e rascunhos. Consultas diretas de vendas usam o mesmo cálculo do painel. As ações de agendamento em lote e movimentação têm uma prévia vinculada à sessão, com confirmação e expiração. Revise quais dados sua organização pode encaminhar ao provedor antes de habilitar esta opção.
- **Prospecção**. Configure `PROSPECT_API_URL`, `PROSPECT_API_KEY` e `PROSPECT_API_NAME` para uma fonte autorizada. O aplicativo usa GET com parâmetros `segment`, `city` e `state` e autenticação Bearer. O endpoint HTTPS retorna até 100 objetos JSON no formato `[{ "id": "registro-estável", "name": "Empresa", "email": "contato@example.com", "phone": "11999999999" }]`. Se o provedor tiver outro contrato, coloque um adaptador autorizado entre o aplicativo e o provedor.
- **WhatsApp**. O botão abre uma conversa com texto editável. O CRM registra o clique e aceita o registro manual, com autor, de mensagens e respostas.

## Testes e manutenção

```sh
npm test
npm run build
```

Com Chromium instalado, execute `CHROMIUM_BIN=/caminho/do/chromium npm test` para incluir formulário em viewport de celular e navegação do vendedor no navegador.

O teste de integração sobe um banco PostgreSQL temporário e inicializa o servidor Next.js. Exercita convites com MFA, entrada pública, atribuição, tarefas, pagamentos idempotentes, compras recorrentes, estorno, cancelamento e isolamento em API, exportação, anexos e consulta de vendas do assistente.

Faça backup com `pg_dump --format=custom --file=maximus.dump "$DATABASE_URL"`. Restrinja acesso ao arquivo. Para verificar a restauração, use um banco isolado, com o papel local `maximus_app` criado, e execute `pg_restore --exit-on-error --no-owner --dbname="$RESTORE_DATABASE_URL" maximus.dump`. Compare as contagens de empresas, contatos, vendas e pagamentos e confira os totais de uma empresa no painel. Execute os testes de isolamento antes de promover uma restauração.

## Implantação com GitHub, Vercel e Supabase

O GitHub guarda o código e executa os testes de integração. A Vercel importa a branch `main` e executa o servidor Next.js. O PostgreSQL fica no Supabase.

1. Em **Connect** no Supabase, copie a URI do **Session pooler** e configure `DATABASE_URL` somente em ambientes protegidos. Use o certificado da instância para verificar TLS, conforme a configuração de SSL do projeto. Defina `DATABASE_SCHEMA=maximus` para manter o CRM em um schema privado. Mantenha esse schema fora da lista de schemas expostos pela Data API.
2. Com essas variáveis no terminal administrativo, execute `npm run migrate` e, no primeiro uso, `npm run admin`. A conta de migração precisa criar o schema e o papel `maximus_app`. Cadastre a chave exibida em seu autenticador e guarde-a com segurança.
3. Importe o repositório no painel da Vercel usando a integração do GitHub. Selecione Next.js, Node.js 24 e a branch `main`. Configure `DATABASE_URL`, `DATABASE_SCHEMA=maximus` e `APP_ORIGIN` com a URL HTTPS final. Informe as credenciais opcionais de integrações apenas nas variáveis do servidor.
4. Após implantar, entre com a conta inicial da Maximus, cadastre uma empresa e envie um lead de teste pelo formulário. Use um banco separado caso habilite prévias com dados graváveis para outras branches.
