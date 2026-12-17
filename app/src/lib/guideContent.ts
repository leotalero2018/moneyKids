/**
 * The parent guide ("Cómo funciona"): what Money Kids is for, how the loop
 * works, what every screen does and why. Kept as structured text here rather
 * than in the i18n files because it is long prose, not interface labels.
 */
export interface GuideSection {
  id: string;
  icon: string;
  title: string;
  /** plain paragraphs */
  body?: string[];
  /** numbered steps or bullet points: a bold lead and its explanation */
  items?: { lead: string; text: string }[];
  ordered?: boolean;
}

export interface Guide { title: string; intro: string; sections: GuideSection[] }

const es: Guide = {
  title: 'Cómo funciona Money Kids',
  intro: 'Money Kids ayuda a que tus hijos entiendan que el dinero se gana aportando algo de valor, ' +
    'que se puede conversar y negociar con respeto, y que una parte se ahorra. Tú decides qué vale la pena ' +
    'y cuánto; ellos lo hacen, lo cuentan y lo cobran.',
  sections: [
    {
      id: 'idea', icon: '💡', title: 'La idea',
      body: [
        'En vez de dar una mesada fija, tus hijos "facturan" lo que hacen, como en un trabajo de verdad: ' +
        'hacen una actividad, la muestran con una foto o su voz y te piden un monto.',
        'Las actividades se agrupan en cuatro pilares que conviene premiar en la infancia: 🧠 Aprender, ' +
        '💪 Valentía, 🌈 Ideas y ❤️ Ayudar. No se trata solo de oficios de la casa: también de leer, ' +
        'atreverse a hablar o resolver un problema.',
        'Money Kids no mueve dinero real. Es la libreta de cuentas de la familia: lleva cuánto ha ganado ' +
        'cada niño, cuánto ahorró y cuánto ya le entregaste.',
      ],
    },
    {
      id: 'loop', icon: '🔁', title: 'Paso a paso', ordered: true,
      items: [
        { lead: 'Crea las actividades', text: 'En ⭐ Actividades, elige del catálogo inicial o crea las tuyas, con un precio sugerido y un dibujo. Así tu hijo sabe qué puede hacer y cuánto vale.' },
        { lead: 'Agrega a tus hijos', text: 'En 🧒 Niños, escribe su nombre y año de nacimiento. La edad define cómo se ve la app para ellos.' },
        { lead: 'Conecta su teléfono', text: 'En el teléfono o tablet del niño abre la dirección /kid, escribe el código de "Mostrar código" (sirve una sola vez) e instala la app desde ahí: se abrirá siempre en su perfil.' },
        { lead: 'Tu hijo envía una factura', text: 'Elige la actividad, agrega una foto o graba su voz contando lo que hizo, y la envía. Te llega a 📋 Facturas con un número rojo.' },
        { lead: 'Tú respondes', text: 'Ves la foto y escuchas la voz. Puedes aprobar, devolverla con un comentario para que la mejore, u ofrecer otro monto. Escribe en "Mensaje para el niño" qué hizo bien: llega con tu respuesta, también al aprobar. Puedes grabarle una respuesta de voz.' },
        { lead: 'El dinero queda en su saldo', text: 'Al aprobar, el monto entra a su saldo "para gastar"; si las deducciones están activas, una parte va a su ahorro.' },
        { lead: 'Entrégale el dinero', text: 'Cuando le das el dinero de verdad (efectivo, transferencia), regístralo en 📈 Progreso → Billetera para que el saldo baje.' },
      ],
    },
    {
      id: 'screens', icon: '🧭', title: 'Qué hay en cada pestaña',
      items: [
        { lead: '📋 Facturas', text: 'Lo que tus hijos te enviaron y espera respuesta. Ábrela para ver la evidencia y decidir, o pídele al otro adulto que la revise con "Compartir por WhatsApp".' },
        { lead: '⭐ Actividades', text: 'Lo que tus hijos pueden hacer para ganar, con su precio. Puedes editar, cambiar el dibujo, ocultar o eliminar.' },
        { lead: '🧒 Niños', text: 'Tus hijos: código para conectar su teléfono, modo por edad, deducciones encendidas o apagadas, y revocar el acceso de un dispositivo perdido.' },
        { lead: '🧒 Niños → Asistente de voz', text: 'Un interruptor por niño que enciende el ayudante de voz en cada actividad. Está apagado hasta que lo actives; la primera vez te pedimos tu permiso.' },
        { lead: '🧒 Niños → Ideas con IA', text: 'Un interruptor por niño que le muestra ✨ Más ideas: tu hijo escribe o dice un tema y una inteligencia artificial le propone actividades nuevas con un precio sugerido. Está apagado hasta que lo actives; la primera vez te pedimos tu permiso.' },
        { lead: '📋 Facturas → Ideas que pidieron', text: 'Las ideas que tus hijos te pidieron. Puedes cambiar el título, la descripción, el pilar, el dibujo y el precio, y luego Aprobar (se vuelve una actividad para todos) o Rechazar. Si hay otro adulto, cuenta la primera decisión.' },
        { lead: '📈 Progreso', text: 'El resumen semanal de cada niño: tareas hechas, lo que aprendió y por qué estuvo bien, su avance en las últimas 8 semanas y su billetera, donde registras el dinero real que le entregas.' },
        { lead: '⚙️ Ajustes', text: 'Montones de monedas, deducciones, invitar a otro adulto, PIN de adulto e idioma.' },
      ],
    },
    {
      id: 'respond', icon: '🤝', title: 'Aprobar, devolver o negociar: por qué importa',
      items: [
        { lead: 'Aprobar', text: 'Reconoce el esfuerzo. El dinero entra a su saldo y tu hijo ve una celebración. Si le dices qué hizo bien, lo verá en su factura y quedará en tu resumen semanal.' },
        { lead: 'Devolver con comentario', text: 'Para cuando falta algo ("te faltó secarlo"). Tu hijo la mejora y la vuelve a enviar: aprende a terminar bien.' },
        { lead: 'Otro monto', text: 'Ofreces un valor distinto. Tu hijo puede aceptarlo o explicar por qué merece lo que pidió: aprende a negociar con argumentos.' },
        { lead: 'Respuesta de voz', text: 'Los niños pequeños no leen: una nota de voz tuya les llega mucho mejor que un texto.' },
      ],
    },
    {
      id: 'money', icon: '🐷', title: 'Saldo, ahorro y deducciones',
      body: [
        'Cada niño tiene dos saldos: "para gastar" y "ahorro". Solo el servidor de la app puede cambiarlos, ' +
        'y solo al aprobar una factura, registrar un pago o al quitar dinero por un castigo; nadie puede editarlos a mano.',
        'Las deducciones (⚙️ Ajustes) imitan un sueldo de verdad: por ejemplo, el paquete inicial manda 20% al ahorro ' +
        'y retiene 10% como "impuesto familiar". Se encienden por niño en 🧒 Niños: conviene empezar sin ' +
        'ellas con los más pequeños y activarlas cuando entiendan la idea.',
        'En su recibo, tu hijo ve lo que le aprobaste, lo que fue al ahorro, lo retenido y lo que le quedó para gastar.',
        'Quitar dinero (📈 Progreso → Billetera) sirve como castigo. Eliges qué pasó y cuánto, y tu hijo ve el motivo; ' +
        'a los pequeños la app se lo lee. Sale solo de lo que tiene para gastar: nunca toca su ahorro ni su mapa. ' +
        'Espera a estar en calma antes de hacerlo, y si te equivocaste, toca Devolver en Movimientos.',
      ],
    },
    {
      id: 'ages', icon: '🎈', title: 'La app crece con tu hijo',
      items: [
        { lead: '5 a 8 años', text: 'Casi sin leer: dibujos grandes, el cerdito habla, elige montos con montones de monedas y manda una foto o su voz.' },
        { lead: '8 a 12 años', text: 'Escribe lo que hizo y el monto, ve su alcancía y su ahorro.' },
        { lead: '12 a 16 años', text: 'Vista más completa, con estadísticas de lo que ha ganado.' },
      ],
      body: ['El modo sigue la edad automáticamente; puedes cambiarlo en 🧒 Niños si tu hijo va más adelante o necesita algo más sencillo.'],
    },
    {
      id: 'kidphone', icon: '📱', title: 'En el teléfono de tu hijo',
      items: [
        { lead: 'Su personaje', text: 'Tocando el ✨ junto a su nombre elige un dinosaurio, animal o personaje que lo representa.' },
        { lead: 'Hermanos en un mismo teléfono', text: 'Con el botón de su personaje arriba, cada hermano cambia a su perfil con un toque. Cada uno ve solo lo suyo.' },
        { lead: 'Mis facturas', text: 'Ve en qué va cada factura, el recibo de las aprobadas y tus comentarios.' },
      ],
    },
    {
      id: 'safety', icon: '🔒', title: 'Seguridad y privacidad',
      items: [
        { lead: 'PIN de adulto', text: 'Si comparten el teléfono, crea un PIN en ⚙️ Ajustes. Así un niño no puede entrar a la vista de adulto y aprobarse a sí mismo.' },
        { lead: 'Cada niño ve solo lo suyo', text: 'Un hermano no puede ver las facturas ni el saldo del otro.' },
        { lead: 'Asistente de voz', text: 'Su voz se envía a OpenAI mientras habla con el asistente; no se guarda audio, solo el texto, que lees en cada factura y en 📈 Progreso. Un ⚠️ marca las conversaciones en las que el asistente mandó a tu hijo con un adulto.' },
        { lead: 'Ideas con IA', text: 'A OpenAI se envía el tema que escribe o dice tu hijo, su grupo de edad, el idioma y los títulos, descripciones y precios de las actividades de tu familia; quitamos los nombres de tu familia. Ninguna idea se vuelve actividad ni llega a una factura sin que tú la apruebes y le pongas el precio.' },
        { lead: 'Notificaciones', text: 'Si las activas en ⚙️ Ajustes, el nombre de tu hijo, la actividad y el valor pasan por Firebase y por el servicio de avisos de tu teléfono (Google, Apple o Mozilla).' },
        { lead: 'Otro adulto', text: 'Invita a la otra mamá, papá o cuidador desde ⚙️ Ajustes con un código de un solo uso. Podrá aprobar facturas y registrar pagos.' },
        { lead: 'Dispositivo perdido', text: 'En 🧒 Niños, "Revocar acceso" desconecta el teléfono de tu hijo.' },
      ],
    },
    {
      id: 'tips', icon: '🌟', title: 'Consejos para empezar',
      items: [
        { lead: 'Pocas actividades al principio', text: 'Tres o cuatro claras, con precios que puedas sostener.' },
        { lead: 'Responde pronto', text: 'Para un niño, una respuesta el mismo día vale más que el monto.' },
        { lead: 'Celebra el ahorro', text: 'Muéstrale cómo crece su ahorro y conversen sobre qué quiere lograr con él.' },
        { lead: 'Paga de verdad', text: 'Entrega el dinero y regístralo en 📈 Progreso: la confianza es la clave del juego.' },
        { lead: 'Una revisión a la semana', text: 'Abre 📈 Progreso el fin de semana: mira qué aprendió, compáralo con la semana anterior y celébralo con tu hijo.' },
      ],
    },
  ],
};

const en: Guide = {
  title: 'How Money Kids works',
  intro: 'Money Kids helps your kids learn that money is earned by adding value, that it can be discussed ' +
    'and negotiated respectfully, and that part of it is saved. You decide what is worth it and how much; ' +
    'they do it, tell you about it and get paid.',
  sections: [
    {
      id: 'idea', icon: '💡', title: 'The idea',
      body: [
        'Instead of a fixed allowance, your kids "invoice" what they do, like a real job: they do an ' +
        'activity, show it with a photo or their voice, and ask for an amount.',
        'Activities fall into four pillars worth rewarding in childhood: 🧠 Learn, 💪 Courage, 🌈 Ideas and ' +
        '❤️ Help. Not just chores: reading, daring to speak up or solving a problem count too.',
        'Money Kids does not move real money. It is the family ledger: how much each kid has earned, saved, ' +
        'and already received from you.',
      ],
    },
    {
      id: 'loop', icon: '🔁', title: 'Step by step', ordered: true,
      items: [
        { lead: 'Create activities', text: 'In ⭐ Activities, pick from the starter catalog or create your own, with a suggested price and a picture, so your kid knows what to do and what it is worth.' },
        { lead: 'Add your kids', text: 'In 🧒 Kids, enter their name and birth year. Their age sets how the app looks for them.' },
        { lead: 'Connect their phone', text: 'On the kid\'s phone or tablet open /kid, type the code from "Show code" (each works once) and install the app from there: it will always open on their profile.' },
        { lead: 'Your kid sends an invoice', text: 'They pick the activity, add a photo or record their voice explaining what they did, and send it. It reaches 📋 Invoices with a red count.' },
        { lead: 'You reply', text: 'See the photo and hear the voice. Approve, return it with a comment so they improve it, or offer another amount. Write what they did well in "Message for the kid": it goes with your reply, approvals too. You can record a voice reply.' },
        { lead: 'The money lands in their balance', text: 'Approved money goes to "to spend"; with deductions on, part of it goes to savings.' },
        { lead: 'Hand over the money', text: 'When you give them real money (cash, transfer), record it in 📈 Progress → Wallet so the balance goes down.' },
      ],
    },
    {
      id: 'screens', icon: '🧭', title: 'What each tab is for',
      items: [
        { lead: '📋 Invoices', text: 'What your kids sent and is waiting for you. Open one to see the evidence and decide, or ask the other adult to review it with "Share by WhatsApp".' },
        { lead: '⭐ Activities', text: 'What your kids can do to earn, with prices. Edit, change the picture, hide or delete.' },
        { lead: '🧒 Kids', text: 'Your kids: the code to connect their phone, age mode, deductions on or off, and revoking a lost device.' },
        { lead: '🧒 Kids → Voice helper', text: 'A switch per kid that turns on the voice helper on each activity. It is off until you turn it on, and the first time we ask for your permission.' },
        { lead: '🧒 Kids → AI ideas', text: 'A switch per kid that shows them ✨ More ideas: your kid types or says a topic and an artificial intelligence suggests new activities with a suggested price. It is off until you turn it on, and the first time we ask for your permission.' },
        { lead: '📋 Invoices → Ideas they asked for', text: 'The ideas your kids asked you for. You can change the title, description, pillar, picture and price, then Approve (it becomes an activity for all of them) or Decline. With another adult, the first decision counts.' },
        { lead: '📈 Progress', text: 'Each kid\'s weekly summary: tasks done, what they learned and why it was good, their trend over the last 8 weeks, and their wallet, where you record the real money you hand over.' },
        { lead: '⚙️ Settings', text: 'Coin piles, deductions, inviting another adult, the adult PIN and language.' },
      ],
    },
    {
      id: 'respond', icon: '🤝', title: 'Approve, return or negotiate: why it matters',
      items: [
        { lead: 'Approve', text: 'Recognises the effort. The money reaches their balance and they get a celebration. Tell them what they did well: they see it on the invoice and it stays in your weekly summary.' },
        { lead: 'Return with a comment', text: 'For when something is missing ("you forgot to dry it"). They fix it and resend: they learn to finish well.' },
        { lead: 'Another amount', text: 'You offer a different value. They can accept or argue why they deserve what they asked: they learn to negotiate with reasons.' },
        { lead: 'Voice reply', text: 'Young kids cannot read yet: a voice note from you reaches them far better than text.' },
      ],
    },
    {
      id: 'money', icon: '🐷', title: 'Balance, savings and deductions',
      body: [
        'Each kid has two balances: "to spend" and "savings". Only the app\'s server can change them, and only ' +
        'when an invoice is approved, a payout is recorded, or money is taken away as a punishment; nobody can edit them by hand.',
        'Deductions (⚙️ Settings) mimic a real paycheck: the starter pack sends 20% to savings and withholds 10% ' +
        'as a "family tax". Turn them on per kid in 🧒 Kids: start without them for the youngest and switch ' +
        'them on once the idea clicks.',
        'On their pay stub, your kid sees what you approved, what went to savings, what was withheld, and what is left to spend.',
        'Take money away (📈 Progress → Wallet) works as a punishment. You choose what happened and how much, and your kid sees ' +
        'why; for young kids the app reads it aloud. It only comes out of what they can spend: never their savings or their map. ' +
        'Wait until you are calm, and if you got it wrong, tap Give back under Movements.',
      ],
    },
    {
      id: 'ages', icon: '🎈', title: 'The app grows with your kid',
      items: [
        { lead: 'Ages 5 to 8', text: 'Barely any reading: big pictures, the pig talks, amounts are coin piles, and they send a photo or their voice.' },
        { lead: 'Ages 8 to 12', text: 'They write what they did and the amount, and see their piggy bank and savings.' },
        { lead: 'Ages 12 to 16', text: 'A fuller view, with stats on what they have earned.' },
      ],
      body: ['The mode follows their age automatically; change it in 🧒 Kids if your kid is ahead or needs something simpler.'],
    },
    {
      id: 'kidphone', icon: '📱', title: 'On your kid\'s phone',
      items: [
        { lead: 'Their character', text: 'Tapping the ✨ next to their name, they pick a dinosaur, animal or character to stand for them.' },
        { lead: 'Siblings on one phone', text: 'With their character button at the top, each sibling switches to their own profile with a tap. Each sees only their own.' },
        { lead: 'My invoices', text: 'Where each invoice stands, the pay stub of approved ones, and your comments.' },
      ],
    },
    {
      id: 'safety', icon: '🔒', title: 'Safety and privacy',
      items: [
        { lead: 'Adult PIN', text: 'If you share the phone, set a PIN in ⚙️ Settings so a kid cannot open the adult view and approve themselves.' },
        { lead: 'Each kid sees only their own', text: 'A sibling cannot see the other\'s invoices or balance.' },
        { lead: 'Voice helper', text: 'Their voice goes to OpenAI while they talk to the helper; no audio is stored, only the text, which you read on each invoice and in 📈 Progress. A ⚠️ marks conversations where the helper sent your kid to a grown-up.' },
        { lead: 'AI ideas', text: 'OpenAI receives the topic your kid types or says, their age group, the language, and the titles, descriptions and prices of your family\'s activities; we remove your family\'s names. No idea becomes an activity or reaches an invoice until you approve it and set its price.' },
        { lead: 'Notifications', text: 'If you turn them on in ⚙️ Settings, your kid\'s name, the activity and the amount pass through Firebase and your phone\'s notification service (Google, Apple or Mozilla).' },
        { lead: 'Another adult', text: 'Invite the other parent or a carer from ⚙️ Settings with a one-time code. They can approve invoices and record payouts.' },
        { lead: 'Lost device', text: 'In 🧒 Kids, "Revoke access" disconnects your kid\'s phone.' },
      ],
    },
    {
      id: 'tips', icon: '🌟', title: 'Tips to get started',
      items: [
        { lead: 'Few activities at first', text: 'Three or four clear ones, at prices you can keep up.' },
        { lead: 'Reply soon', text: 'For a kid, an answer the same day matters more than the amount.' },
        { lead: 'Celebrate saving', text: 'Show them their savings growing and talk about what they want to reach with it.' },
        { lead: 'Pay for real', text: 'Hand over the money and record it in 📈 Progress: trust is what makes it work.' },
        { lead: 'A weekly check-in', text: 'Open 📈 Progress at the weekend: see what they learned, compare with last week, and celebrate it with your kid.' },
      ],
    },
  ],
};

export function guideFor(language: string | undefined): Guide {
  return language === 'en' ? en : es;
}
