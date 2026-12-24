// A small browser example of the travel quiz prompt. No model or network calls.
const quiz = document.querySelector('[data-quiz]');
if (quiz) {
    const phrases = [
        { word: 'el andén', meaning: 'The platform' },
        { word: 'el billete', meaning: 'The ticket' },
        { word: 'la salida', meaning: 'The exit' }
    ];
    const answers = ['The ticket', 'The platform', 'The exit'];
    const count = quiz.querySelector('[data-count]');
    const title = quiz.querySelector('[data-word]');
    const actions = quiz.querySelector('[data-actions]');
    const message = quiz.querySelector('[data-message]');
    const label = quiz.querySelector('[data-label]');
    let questions, missed, current;

    function button(text, action) {
        const el = document.createElement('button');
        el.type = 'button';
        el.textContent = text;
        el.addEventListener('click', action);
        actions.append(el);
        return el;
    }

    function showQuestion(focus) {
        const item = questions[current];
        label.textContent = 'Spanish';
        count.textContent = (current + 1) + ' / ' + questions.length;
        title.lang = 'es';
        title.textContent = item.word;
        message.textContent = 'Choose the English translation';
        actions.replaceChildren();
        answers.forEach(answer => {
            button(answer, () => {
                const correct = answer === item.meaning;
                if (!correct) missed.push(item);
                for (const option of actions.children) {
                    option.disabled = true;
                    if (option.textContent === item.meaning) {
                        option.className = 'correct';
                        option.textContent += '  ✓';
                    } else if (option.textContent === answer) {
                        option.className = 'wrong';
                        option.textContent += '  ✕';
                    }
                }
                message.textContent = correct ? 'Correct!' : 'Answer — ' + item.meaning;
                const last = current + 1 === questions.length;
                const next = button(last ? 'See score →' : 'Next →', () => {
                    current++;
                    if (last) showScore();
                    else showQuestion(true);
                });
                next.className = 'quiz-next';
                next.focus({preventScroll: true});
            });
        });
        if (focus) actions.firstElementChild.focus({preventScroll: true});
    }

    function showScore() {
        title.lang = 'en';
        title.textContent = (questions.length - missed.length) + ' of ' + questions.length;
        label.textContent = 'Your score';
        count.textContent = '';
        message.textContent = missed.length ? 'Practice the words you missed.' : '¡Perfecto! All correct.';
        actions.replaceChildren();
        if (missed.length) button('Retry missed', () => start(missed, true));
        button('Play again', () => start(phrases, true));
        actions.firstElementChild.focus({preventScroll: true});
    }

    function start(items, focus) {
        questions = items;
        missed = [];
        current = 0;
        showQuestion(focus);
    }

    start(phrases, false);
}
