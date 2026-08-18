"""
Seed script: populates the `cards` table with C2PCT methodology questions across 7 decks.

Run inside the backend container (after migrations):
    python -m app.db.seed
"""

import logging
from sqlalchemy.orm import Session as DBSession
from sqlalchemy import select, delete

from app.db.database import get_engine, get_session_local, Base
from app.db.models import Card, CardPhase

logging.basicConfig(level=logging.INFO)
log = logging.getLogger(__name__)

# Each tuple: (phase, order_in_phase, question_text, fos_type, translations)

CARDS: list[tuple[str, int, str, str | None, dict | None]] = [
    # ── Deck A: Understand ──────────────────────────────────────────────────
    (CardPhase.UNDERSTAND.value, 0, "State the core question of your assignment.", "student", {"fr": "Énoncez la question centrale de votre devoir.", "es": "Enuncie la pregunta central de su tarea.", "ar": "اذكر السؤال الأساسي لمهمتك."}),
    (CardPhase.UNDERSTAND.value, 0, "Define the learning barrier your students face.", "teacher", {"fr": "Définissez l'obstacle d'apprentissage auquel vos étudiants sont confrontés.", "es": "Defina la barrera de aprendizaje que enfrentan sus estudiantes.", "ar": "حدد حاجز التعلم الذي يواجهه طلابك."}),
    (CardPhase.UNDERSTAND.value, 0, "Formulate the main research gap or problem.", "researcher", {"fr": "Formulez l'écart de recherche principal ou le problème.", "es": "Formule la principal brecha o problema de investigación.", "ar": "صيغ الفجوة البحثية الرئيسية أو المشكلة."}),
    (CardPhase.UNDERSTAND.value, 0, "Define the specific skill gap to address.", "instructional_designer", {"fr": "Définissez l'écart de compétences spécifique à combler.", "es": "Defina la brecha de habilidades específica a abordar.", "ar": "حدد فجوة المهارات المحددة التي يجب معالجتها."}),
    (CardPhase.UNDERSTAND.value, 0, "State the community need you are targeting.", "organization", {"fr": "Énoncez le besoin communautaire que vous ciblez.", "es": "Enuncie la necesidad comunitaria que está abordando.", "ar": "اذكر احتياجات المجتمع التي تستهدفها."}),
    (CardPhase.UNDERSTAND.value, 0, "Identify the strategic bottleneck to solve.", "decision_maker", {"fr": "Identifiez le goulot d'étranglement stratégique à résoudre.", "es": "Identifique el cuello de botella estratégico a resolver.", "ar": "حدد عنق الزجاجة الاستراتيجي الذي يجب حله."}),
    (CardPhase.UNDERSTAND.value, 1, "List everyone directly affected by this issue.", "generalized", {"fr": "Listez toutes les personnes directement touchées par ce problème.", "es": "Enumere a todas las personas directamente afectadas por este problema.", "ar": "اذكر كل من تأثر بشكل مباشر بهذه المشكلة."}),
    (CardPhase.UNDERSTAND.value, 2, "Summarize what is already known about the situation.", "generalized", {"fr": "Résumez ce qui est déjà connu à propos de la situation.", "es": "Resuma lo que ya se sabe sobre la situación.", "ar": "لخص ما هو معروف بالفعل عن الموقف."}),
    (CardPhase.UNDERSTAND.value, 3, "Identify the limits and constraints you must respect.", "generalized", {"fr": "Identifiez les limites et contraintes que vous devez respecter.", "es": "Identifique los límites y restricciones que debe respetar.", "ar": "حدد الحدود والقيود التي يجب عليك احترامها."}),
    (CardPhase.UNDERSTAND.value, 4, "Define what clear success looks like here.", "generalized", {"fr": "Définissez ce à quoi ressemble un succès clair ici.", "es": "Defina cómo es un éxito claro aquí.", "ar": "حدد ما يبدو عليه النجاح الواضح هنا."}),
    (CardPhase.UNDERSTAND.value, 5, "List the key people involved in this problem.", "generalized", {"fr": "Listez les personnes clés impliquées dans ce problème.", "es": "Enumere a las personas clave involucradas en este problema.", "ar": "اذكر الأشخاص الرئيسيين المشاركين في هذه المشكلة."}),
    (CardPhase.UNDERSTAND.value, 6, "Rephrase this problem clearly in your own words.", "generalized", {"fr": "Reformulez ce problème clairement dans vos propres mots.", "es": "Reformule este problema claramente con sus propias palabras.", "ar": "أعد صياغة هذه المشكلة بوضوح بكلماتك الخاصة."}),
    (CardPhase.UNDERSTAND.value, 0, "State the core problem you are trying to solve.", "generalized", {"fr": "Énoncez le problème central que vous essayez de résoudre.", "es": "Enuncie el problema central que está intentando resolver.", "ar": "اذكر المشكلة الأساسية التي تحاول حلها."}),

    # ── Deck B: Decompose ───────────────────────────────────────────────────
    (CardPhase.DECOMPOSE.value, 0, "Break this assignment into manageable tasks.", "student", {"fr": "Décomposez ce devoir en tâches gérables.", "es": "Divida esta tarea en tareas manejables.", "ar": "قسم هذه المهمة إلى مهام يمكن إدارتها."}),
    (CardPhase.DECOMPOSE.value, 7, "Explain how the solved pieces fit back together.", "generalized", {"fr": "Expliquez comment les morceaux résolus s'assemblent.", "es": "Explique cómo encajan las piezas resueltas.", "ar": "اشرح كيف يتم تجميع القطع التي تم حلها معًا."}),
    (CardPhase.DECOMPOSE.value, 6, "Find a sub-problem that can be solved independently.", "generalized", {"fr": "Trouvez un sous-problème qui peut être résolu indépendamment.", "es": "Encuentre un subproblema que pueda resolverse de forma independiente.", "ar": "ابحث عن مشكلة فرعية يمكن حلها بشكل مستقل."}),
    (CardPhase.DECOMPOSE.value, 5, "Outline a simplified version of this problem.", "generalized", {"fr": "Esquissez une version simplifiée de ce problème.", "es": "Esboce una versión simplificada de este problema.", "ar": "حدد نسخة مبسطة من هذه المشكلة."}),
    (CardPhase.DECOMPOSE.value, 4, "Identify the easiest part and the hardest part.", "generalized", {"fr": "Identifiez la partie la plus facile et la plus difficile.", "es": "Identifique la parte más fácil y la más difícil.", "ar": "حدد الجزء الأسهل والجزء الأصعب."}),
    (CardPhase.DECOMPOSE.value, 3, "Sequence the parts in optimal order for execution.", "generalized", {"fr": "Séquencez les parties dans l'ordre optimal pour l'exécution.", "es": "Secuencie las partes en el orden óptimo para la ejecución.", "ar": "رتب الأجزاء بالترتيب الأمثل للتنفيذ."}),
    (CardPhase.DECOMPOSE.value, 2, "Map how the sub-problems depend on each other.", "generalized", {"fr": "Cartographiez comment les sous-problèmes dépendent les uns des autres.", "es": "Mapee cómo dependen los subproblemas entre sí.", "ar": "حدد كيف تعتمد المشكلات الفرعية على بعضها البعض."}),
    (CardPhase.DECOMPOSE.value, 1, "Identify the very first sub-problem to tackle.", "generalized", {"fr": "Identifiez le tout premier sous-problème à aborder.", "es": "Identifique el primer subproblema a abordar.", "ar": "حدد أول مشكلة فرعية يجب معالجتها."}),
    (CardPhase.DECOMPOSE.value, 0, "Break this initiative into project milestones.", "decision_maker", {"fr": "Décomposez cette initiative en jalons de projet.", "es": "Divida esta iniciativa en hitos del proyecto.", "ar": "قسم هذه المبادرة إلى مراحل رئيسية للمشروع."}),
    (CardPhase.DECOMPOSE.value, 0, "Divide this campaign into phased action steps.", "organization", {"fr": "Divisez cette campagne en étapes d'action phasées.", "es": "Divida esta campaña en pasos de acción por fases.", "ar": "قسم هذه الحملة إلى خطوات عمل مرحلية."}),
    (CardPhase.DECOMPOSE.value, 0, "Break this objective into learning activities.", "instructional_designer", {"fr": "Décomposez cet objectif en activités d'apprentissage.", "es": "Divida este objetivo en actividades de aprendizaje.", "ar": "قسم هذا الهدف إلى أنشطة تعليمية."}),
    (CardPhase.DECOMPOSE.value, 0, "Split this topic into researchable sub-questions.", "researcher", {"fr": "Divisez ce sujet en sous-questions explorables par la recherche.", "es": "Divida este tema en subpreguntas investigables.", "ar": "قسم هذا الموضوع إلى أسئلة فرعية قابلة للبحث."}),
    (CardPhase.DECOMPOSE.value, 0, "Divide this lesson into simple learning steps.", "teacher", {"fr": "Divisez cette leçon en étapes d'apprentissage simples.", "es": "Divida esta lección en pasos de aprendizaje simples.", "ar": "قسم هذا الدرس إلى خطوات تعليمية بسيطة."}),
    (CardPhase.DECOMPOSE.value, 0, "Split this problem into smaller sub-problems.", "generalized", {"fr": "Divisez ce problème en sous-problèmes plus petits.", "es": "Divida este problema en subproblemas más pequeños.", "ar": "قسم هذه المشكلة إلى مشكلات فرعية أصغر."}),

    # ── Deck C: Structure ───────────────────────────────────────────────────
    (CardPhase.STRUCTURE.value, 0, "Detail the reasoning for your solution path.", "student", {"fr": "Détaillez le raisonnement pour votre chemin de solution.", "es": "Detalle el razonamiento para su camino de solución.", "ar": "فصل التفكير الخاص بمسار الحل الخاص بك."}),
    (CardPhase.STRUCTURE.value, 0, "Outline your educational approach for this topic.", "teacher", {"fr": "Esquissez votre approche éducative pour ce sujet.", "es": "Esboce su enfoque educativo para este tema.", "ar": "حدد نهجك التعليمي لهذا الموضوع."}),
    (CardPhase.STRUCTURE.value, 0, "Framework the scientific method for your study.", "researcher", {"fr": "Cadrez la méthode scientifique pour votre étude.", "es": "Enmarque el método científico para su estudio.", "ar": "أطر المنهج العلمي لدراستك."}),
    (CardPhase.STRUCTURE.value, 0, "Map the scenario for this learning pathway.", "instructional_designer", {"fr": "Cartographiez le scénario pour ce parcours d'apprentissage.", "es": "Mapee el escenario para esta ruta de aprendizaje.", "ar": "حدد سيناريو مسار التعلم هذا."}),
    (CardPhase.STRUCTURE.value, 0, "Structure the discussion framework for consensus.", "organization", {"fr": "Structurez le cadre de discussion pour le consensus.", "es": "Estructure el marco de discusión para el consenso.", "ar": "هيكل إطار المناقشة للتوصل إلى إجماع."}),
    (CardPhase.STRUCTURE.value, 0, "Lay out the strategic roadmap for this decision.", "decision_maker", {"fr": "Exposez la feuille de route stratégique pour cette décision.", "es": "Exponga la hoja de ruta estratégica para esta decisión.", "ar": "ضع خريطة الطريق الاستراتيجية لهذا القرار."}),
    (CardPhase.STRUCTURE.value, 1, "Show the reasoning that links evidence to conclusion.", "generalized", {"fr": "Montrez le raisonnement qui lie les preuves à la conclusion.", "es": "Muestre el razonamiento que vincula la evidencia con la conclusión.", "ar": "أظهر التفكير الذي يربط الأدلة بالاستنتاج."}),
    (CardPhase.STRUCTURE.value, 2, "Identify a recurring pattern you can rely on.", "generalized", {"fr": "Identifiez un modèle récurrent sur lequel vous pouvez compter.", "es": "Identifique un patrón recurrente en el que pueda confiar.", "ar": "حدد نمطًا متكررًا يمكنك الاعتماد عليه."}),
    (CardPhase.STRUCTURE.value, 3, "State the strategy you chose and why it fits best.", "generalized", {"fr": "Énoncez la stratégie que vous avez choisie et pourquoi elle convient le mieux.", "es": "Enuncie la estrategia que eligió y por qué es la que mejor se adapta.", "ar": "اذكر الاستراتيجية التي اخترتها ولماذا هي الأنسب."}),
    (CardPhase.STRUCTURE.value, 4, "Reason through the problem in the reverse direction.", "generalized", {"fr": "Raisonnez sur le problème dans la direction opposée.", "es": "Razone sobre el problema en la dirección opuesta.", "ar": "فكر في المشكلة في الاتجاه المعاكس."}),
    (CardPhase.STRUCTURE.value, 5, "Apply known rules, formulas, or properties to this case.", "generalized", {"fr": "Appliquez les règles, formules ou propriétés connues à ce cas.", "es": "Aplique reglas, fórmulas o propiedades conocidas a este caso.", "ar": "طبق القواعد أو الصيغ أو الخصائص المعروفة على هذه الحالة."}),
    (CardPhase.STRUCTURE.value, 6, "Represent this relationship using a formula or model.", "generalized", {"fr": "Représentez cette relation en utilisant une formule ou un modèle.", "es": "Represente esta relación usando una fórmula o modelo.", "ar": "مثل هذه العلاقة باستخدام صيغة أو نموذج."}),
    (CardPhase.STRUCTURE.value, 7, "Determine the next logical step from your current point.", "generalized", {"fr": "Déterminez la prochaine étape logique à partir de votre point actuel.", "es": "Determine el siguiente paso lógico desde su punto actual.", "ar": "حدد الخطوة المنطقية التالية من نقطتك الحالية."}),
    (CardPhase.STRUCTURE.value, 0, "Outline your step-by-step plan to reach a solution.", "generalized", {"fr": "Esquissez votre plan étape par étape pour atteindre une solution.", "es": "Esboce su plan paso a paso para llegar a una solución.", "ar": "حدد خطتك خطوة بخطوة للوصول إلى حل."}),

    # ── Deck D: Transfer & Generalize ────────────────────────────────────────
    (CardPhase.TRANSFER_GENERALIZE.value, 2, "Could this solution be reused elsewhere?", "generalized", {"fr": "Cette solution pourrait-elle être réutilisée ailleurs ?", "es": "¿Podría reutilizarse esta solución en otro lugar?", "ar": "هل يمكن إعادة استخدام هذا الحل في مكان آخر؟"}),
    (CardPhase.TRANSFER_GENERALIZE.value, 6, "How could you adapt this solution to a new problem?", "generalized", {"fr": "Comment pourriez-vous adapter cette solution à un nouveau problème ?", "es": "¿Cómo podría adaptar esta solución a un nuevo problema?", "ar": "كيف يمكنك تكييف هذا الحل مع مشكلة جديدة؟"}),
    (CardPhase.TRANSFER_GENERALIZE.value, 5, "What stays true no matter the context?", "generalized", {"fr": "Qu'est-ce qui reste vrai quel que soit le contexte ?", "es": "¿Qué permanece verdadero independientemente del contexto?", "ar": "ما الذي يظل صحيحًا بغض النظر عن السياق؟"}),
    (CardPhase.TRANSFER_GENERALIZE.value, 4, "Would this approach still work with different numbers or conditions?", "generalized", {"fr": "Cette approche fonctionnerait-elle toujours avec des nombres ou des conditions différents ?", "es": "¿Seguiría funcionando este enfoque con números o condiciones diferentes?", "ar": "هل سيعمل هذا النهج مع أرقام أو ظروف مختلفة؟"}),
    (CardPhase.TRANSFER_GENERALIZE.value, 3, "What general rule can you draw from this case?", "generalized", {"fr": "Quelle règle générale pouvez-vous tirer de ce cas ?", "es": "¿Qué regla general puede extraer de este caso?", "ar": "ما هي القاعدة العامة التي يمكنك استخلاصها من هذه الحالة؟"}),
    (CardPhase.TRANSFER_GENERALIZE.value, 2, "Apply this decision strategy to another department.", "decision_maker", {"fr": "Appliquez cette stratégie de décision à un autre département.", "es": "Aplique esta estrategia de decisión a otro departamento.", "ar": "طبق استراتيجية القرار هذه على قسم آخر."}),
    (CardPhase.TRANSFER_GENERALIZE.value, 2, "Scale this campaign model to a new community.", "organization", {"fr": "Mettez à l'échelle ce modèle de campagne vers une nouvelle communauté.", "es": "Escale este modelo de campaña a una nueva comunidad.", "ar": "قم بتوسيع نموذج الحملة هذا ليشمل مجتمعًا جديدًا."}),
    (CardPhase.TRANSFER_GENERALIZE.value, 2, "Reuse this instructional model for another course.", "instructional_designer", {"fr": "Réutilisez ce modèle pédagogique pour un autre cours.", "es": "Reutilice este modelo instructivo para otro curso.", "ar": "أعد استخدام هذا النموذج التعليمي لدورة أخرى."}),
    (CardPhase.TRANSFER_GENERALIZE.value, 2, "Apply this methodology to a new dataset.", "researcher", {"fr": "Appliquez cette méthodologie à un nouveau jeu de données.", "es": "Aplique esta metodología a un nuevo conjunto de datos.", "ar": "طبق هذه المنهجية على مجموعة بيانات جديدة."}),
    (CardPhase.TRANSFER_GENERALIZE.value, 2, "Reuse this teaching activity for another topic.", "teacher", {"fr": "Réutilisez cette activité d'enseignement pour un autre sujet.", "es": "Reutilice esta actividad de enseñanza para otro tema.", "ar": "أعد استخدام هذا النشاط التعليمي لموضوع آخر."}),
    (CardPhase.TRANSFER_GENERALIZE.value, 2, "Adapt this solution to your next homework task.", "student", {"fr": "Adaptez cette solution à votre prochain devoir.", "es": "Adapte esta solución a su próxima tarea.", "ar": "كيف يمكنك تكييف هذا الحل مع واجبك المنزلي القادم؟"}),
    (CardPhase.TRANSFER_GENERALIZE.value, 1, "What other situation does this problem remind you of?", "generalized", {"fr": "À quelle autre situation ce problème vous fait-il penser ?", "es": "¿A qué otra situación le recuerda este problema?", "ar": "ما هي الحالة الأخرى التي تذكرك بها هذه المشكلة؟"}),
    (CardPhase.TRANSFER_GENERALIZE.value, 0, "Have you solved something like this before?", "generalized", {"fr": "Avez-vous déjà résolu quelque chose de similaire ?", "es": "¿Ha resuelto algo como esto antes?", "ar": "هل سبق لك حل شيء من هذا القبيل؟"}),

    # ── Deck E: Communicate ─────────────────────────────────────────────────
    (CardPhase.COMMUNICATE.value, 1, "Map out stakeholder interactions visually.", "organization", {"fr": "Cartographiez visuellement les interactions des parties prenantes.", "es": "Mapee visualmente las interacciones de las partes interesadas.", "ar": "حدد تفاعلات أصحاب المصلحة بصريًا."}),
    (CardPhase.COMMUNICATE.value, 2, "What is the one sentence that sums up your idea?", "generalized", {"fr": "Quelle est la phrase qui résume votre idée ?", "es": "¿Cuál es la oración que resume su idea?", "ar": "ما هي الجملة التي تلخص فكرتك؟"}),
    (CardPhase.COMMUNICATE.value, 3, "Who needs to hear this, and how should you say it?", "generalized", {"fr": "Qui doit entendre cela, et comment devriez-vous le dire ?", "es": "¿Quién necesita escuchar esto y cómo debería decirlo?", "ar": "من يحتاج لسماع هذا، وكيف يجب أن تقوله؟"}),
    (CardPhase.COMMUNICATE.value, 3, "Pitch your reasoning to your reviewer.", "student", {"fr": "Présentez votre raisonnement à votre évaluateur.", "es": "Presente su razonamiento a su revisor.", "ar": "قدم تفكيرك لمراجعك."}),
    (CardPhase.COMMUNICATE.value, 3, "Adapt your tone to engage diverse students.", "teacher", {"fr": "Adaptez votre ton pour engager des étudiants diversifiés.", "es": "Adapte su tono para involucrar a estudiantes diversos.", "ar": "كيف تتكيف نبرة صوتك لجذب الطلاب المتنوعين؟"}),
    (CardPhase.COMMUNICATE.value, 3, "Target your message to journal reviewers.", "researcher", {"fr": "Ciblez votre message pour les relecteurs de revues.", "es": "Dirija su mensaje a los revisores de revistas.", "ar": "وجه رسالتك لمراجعي المجلات العلمية."}),
    (CardPhase.COMMUNICATE.value, 3, "Tailor your material to learner needs.", "instructional_designer", {"fr": "Adaptez votre matériel aux besoins des apprenants.", "es": "Adapte su material a las necesidades del alumno.", "ar": "قم بتخصيص موادك التعليمية لتلبية احتياجات المتعلمين."}),

    # ── Deck F: Evaluate & Improve ──────────────────────────────────────────
    (CardPhase.EVALUATE_IMPROVE.value, 2, "Spot hidden operational assumptions made.", "organization", {"fr": "Repérez les hypothèses opérationnelles cachées.", "es": "Detecte las suposiciones operativas ocultas.", "ar": "حدد الافتراضات التشغيلية الخفية."}),
    (CardPhase.EVALUATE_IMPROVE.value, 2, "Uncover hidden biases in your decision model.", "decision_maker", {"fr": "Découvrez les biais cachés dans votre modèle de décision.", "es": "Descubra los sesgos ocultos en su modelo de decisión.", "ar": "اكشف التحيزات الخفية في نموذج قرارك."}),
    (CardPhase.EVALUATE_IMPROVE.value, 3, "Where could this solution fail?", "generalized", {"fr": "Où cette solution pourrait-elle échouer ?", "es": "¿Dónde podría fallar esta solución?", "ar": "أين يمكن أن يفشل هذا الحل؟"}),
    (CardPhase.EVALUATE_IMPROVE.value, 4, "What creative alternative haven't you tried yet?", "generalized", {"fr": "Quelle alternative créative n'avez-vous pas encore essayée ?", "es": "¿Qué alternativa creativa aún no ha probado?", "ar": "ما هو البديل الإبداعي الذي لم تجربه بعد؟"}),
    (CardPhase.EVALUATE_IMPROVE.value, 4, "Try an alternative problem-solving approach.", "student", {"fr": "Essayez une approche alternative de résolution de problèmes.", "es": "Pruebe un enfoque alternativo de resolución de problemas.", "ar": "جرب نهجًا بديلاً لحل المشكلات."}),
    (CardPhase.EVALUATE_IMPROVE.value, 4, "Propose a new active-learning technique.", "teacher", {"fr": "Proposez une nouvelle technique d'apprentissage actif.", "es": "Proponga una nueva técnica de aprendizaje activo.", "ar": "اقترح أسلوبًا جديدًا للتعلم النشط."}),
    (CardPhase.EVALUATE_IMPROVE.value, 4, "Explore a new experimental alternative.", "researcher", {"fr": "Explorez une nouvelle alternative expérimentale.", "es": "Explore una nueva alternativa experimental.", "ar": "استكشف بديلاً تجريبيًا جديدًا."}),
    (CardPhase.EVALUATE_IMPROVE.value, 4, "Try a alternative pedagogical media format.", "instructional_designer", {"fr": "Essayez un format de média pédagogique alternatif.", "es": "Pruebe un formato de medio pedagógico alternativo.", "ar": "جرب تنسيق وسائط تعليمية بديلاً."}),
    (CardPhase.EVALUATE_IMPROVE.value, 4, "Develop collaborative outreach alternatives.", "organization", {"fr": "Développez des alternatives de sensibilisation collaboratives.", "es": "Desarrolle alternativas de divulgación colaborativa.", "ar": "طور بدائل تعاونية للتوعية."}),
    (CardPhase.EVALUATE_IMPROVE.value, 4, "Explore alternative strategic scenarios.", "decision_maker", {"fr": "Explorez des scénarios stratégiques alternatifs.", "es": "Explore escenarios estratégicos alternativos.", "ar": "استكشف سيناريوهات استراتيجية بديلة."}),
    (CardPhase.EVALUATE_IMPROVE.value, 5, "How would you test this against a new case?", "generalized", {"fr": "Comment testeriez-vous cela face à un nouveau cas ?", "es": "¿Cómo probaría esto frente a un nuevo caso?", "ar": "كيف تختبر هذا في مواجهة حالة جديدة؟"}),
    (CardPhase.EVALUATE_IMPROVE.value, 6, "What is the weakest part of your current answer?", "generalized", {"fr": "Quelle est la partie la plus faible de votre réponse actuelle ?", "es": "¿Cuál es la parte más débil de su respuesta actual?", "ar": "ما هو أضعف جزء في إجابتك الحالية؟"}),
    (CardPhase.EVALUATE_IMPROVE.value, 0, "How do you know your solution actually works?", "generalized", {"fr": "Comment savez-vous que votre solution fonctionne réellement ?", "es": "¿Cómo sabe que su solución realmente funciona?", "ar": "كيف تعرف أن حلك يعمل بالفعل؟"}),
    (CardPhase.EVALUATE_IMPROVE.value, 1, "What would make this solution even better?", "generalized", {"fr": "Qu'est-ce qui rendrait cette solution encore meilleure ?", "es": "¿Qué haría que esta solución fuera aún mejor?", "ar": "ما الذي يجعل هذا الحل أفضل؟"}),
    (CardPhase.EVALUATE_IMPROVE.value, 2, "What did you assume that might be wrong?", "generalized", {"fr": "Qu'avez-vous supposé qui pourrait être faux ?", "es": "¿Qué supuso que podría estar mal?", "ar": "ما الذي افترضته وقد يكون خطأ؟"}),
    (CardPhase.EVALUATE_IMPROVE.value, 2, "Check your assumptions on this assignment.", "student", {"fr": "Vérifiez vos hypothèses sur ce devoir.", "es": "Verifique sus suposiciones en esta tarea.", "ar": "تحقق من افتراضاتك في هذه المهمة."}),
    (CardPhase.EVALUATE_IMPROVE.value, 2, "Identify teaching biases in your lesson plan.", "teacher", {"fr": "Identifiez les biais d'enseignement dans votre plan de leçon.", "es": "Identifique los sesgos de enseñanza en su plan de lección.", "ar": "حدد تحيزات التدريس في خطة درسك."}),
    (CardPhase.EVALUATE_IMPROVE.value, 2, "Challenge core scientific assumptions made.", "researcher", {"fr": "Remettez en question les hypothèses scientifiques fondamentales faites.", "es": "Desafíe las suposiciones científicas fundamentales hechas.", "ar": "تحدَّ الافتراضات العلمية الأساسية التي تم اتخاذها."}),
    (CardPhase.EVALUATE_IMPROVE.value, 2, "Question assumptions about learner abilities.", "instructional_designer", {"fr": "Remettez en question les hypothèses sur les capacités des apprenants.", "es": "Cuestione las suposiciones sobre las capacidades de los alumnos.", "ar": "تشكيك في الافتراضات حول قدرات المتعلمين."}),

    # ── Deck G: Metacognition ───────────────────────────────────────────────
    (CardPhase.METACOGNITION.value, 0, "Examine your strategic decision mechanisms.", "decision_maker", {"fr": "Examinez vos mécanismes de décision stratégique.", "es": "Examine sus mecanismos de decisión estratégica.", "ar": "افحص آليات اتخاذ القرار الاستراتيجي لديك."}),
    (CardPhase.METACOGNITION.value, 0, "What did you learn about how you think?", "generalized", {"fr": "Qu'avez-vous appris sur votre façon de penser ?", "es": "¿Qué aprendió sobre cómo piensa?", "ar": "ما الذي تعلمته عن طريقة تفكيرك؟"}),
    (CardPhase.METACOGNITION.value, 0, "Reflect on your personal study strategies.", "student", {"fr": "Réfléchissez à vos stratégies d'étude personnelles.", "es": "Reflexione sobre sus estrategias de estudio personales.", "ar": "تأمل في استراتيجيات دراستك الشخصية."}),
    (CardPhase.METACOGNITION.value, 0, "Reflect on how this reframes your teaching.", "teacher", {"fr": "Réfléchissez à la façon dont cela recadre votre enseignement.", "es": "Reflexione sobre cómo esto replantea su enseñanza.", "ar": "تأمل في كيفية إعادة صياغة هذا لتدريسك."}),
    (CardPhase.METACOGNITION.value, 0, "Evaluate the validity of your reasoning.", "researcher", {"fr": "Évaluez la validité de votre raisonnement.", "es": "Evalúe la validez de su razonamiento.", "ar": "قم بتقييم صحة تفكيرك."}),
    (CardPhase.METACOGNITION.value, 0, "Explain why this teaching strategy worked.", "instructional_designer", {"fr": "Expliquez pourquoi cette stratégie d'enseignement a fonctionné.", "es": "Explique por qué funcionó esta estrategia de enseñanza.", "ar": "اشرح لماذا نجحت استراتيجية التدريس هذه."}),
    (CardPhase.METACOGNITION.value, 0, "Analyze your group's collaborative dynamic.", "organization", {"fr": "Analysez la dynamique collaborative de votre groupe.", "es": "Analice la dinámica colaborativa de su grupo.", "ar": "حلل ديناميكية التعاون في مجموعتك."}),
    (CardPhase.METACOGNITION.value, 1, "Where did you get stuck, and why?", "generalized", {"fr": "Où avez-vous été bloqué, et pourquoi ?", "es": "¿Dónde se quedó atascado y por qué?", "ar": "أين واجهت صعوبة ولماذا؟"}),
    (CardPhase.METACOGNITION.value, 2, "What would you do differently next time?", "generalized", {"fr": "Que feriez-vous différemment la prochaine fois ?", "es": "¿Qué haría de manera diferente la próxima vez?", "ar": "ما الذي ستفعله بشكل مختلف في المرة القادمة؟"}),
    (CardPhase.METACOGNITION.value, 3, "What strategy worked best for you today?", "generalized", {"fr": "Quelle stratégie a le mieux fonctionné pour vous aujourd'hui ?", "es": "¿Qué estrategia le funcionó mejor hoy?", "ar": "ما هي الاستراتيجية التي نجحت معك بشكل أفضل اليوم؟"}),
    (CardPhase.METACOGNITION.value, 4, "How confident are you in your reasoning, and why?", "generalized", {"fr": "À quel point êtes-vous confiant dans votre raisonnement, et pourquoi ?", "es": "¿Qué tan seguro está de su razonamiento y por qué?", "ar": "ما مدى ثقتك في تفكيرك ولماذا؟"}),
    (CardPhase.METACOGNITION.value, 4, "Build confidence in your task execution.", "student", {"fr": "Renforcez votre confiance dans l'exécution de vos tâches.", "es": "Genere confianza en la ejecución de sus tareas.", "ar": "ابنِ الثقة في تنفيذ مهامك."}),
    (CardPhase.METACOGNITION.value, 4, "Assess confidence in student engagement.", "teacher", {"fr": "Évaluez la confiance dans l'engagement des étudiants.", "es": "Evalúe la confianza en el compromiso de los estudiantes.", "ar": "قيم الثقة في مشاركة الطلاب."}),
    (CardPhase.METACOGNITION.value, 4, "Assess confidence in your scientific logic.", "researcher", {"fr": "Évaluez la confiance dans votre logique scientifique.", "es": "Evalúe la confianza en su lógica científica.", "ar": "قيم الثقة في منطقك العلمي."}),
    (CardPhase.METACOGNITION.value, 4, "Justify your pedagogical choices clearly.", "instructional_designer", {"fr": "Justifiez clairement vos choix pédagogiques.", "es": "Justifique claramente sus elecciones pedagógicas.", "ar": "برر خياراتك التربوية بوضوح."}),
    (CardPhase.METACOGNITION.value, 4, "Evaluate confidence in team alignment.", "organization", {"fr": "Évaluez la confiance dans l'alignement de l'équipe.", "es": "Evalúe la confianza en la alineación del equipo.", "ar": "قيم الثقة في توافق الفريق."}),
    (CardPhase.METACOGNITION.value, 4, "Evaluate confidence in reducing decision risk.", "decision_maker", {"fr": "Évaluez la confiance dans la réduction des risques de décision.", "es": "Evalúe la confianza en la reducción del riesgo de decisión.", "ar": "قيم الثقة في تقليل مخاطر القرار."}),
    (CardPhase.METACOGNITION.value, 5, "What surprised you during this process?", "generalized", {"fr": "Qu'est-ce qui vous a surpris au cours de ce processus ?", "es": "¿Qué le sorprendió durante este proceso?", "ar": "ما الذي فاجأك خلال هذه العملية؟"}),
    (CardPhase.METACOGNITION.value, 6, "What question are you still asking yourself?", "generalized", {"fr": "Quelle question vous posez-vous encore ?", "es": "¿Qué pregunta se sigue haciendo?", "ar": "ما هو السؤال الذي لا تزال تطرحه على نفسك؟"}),
]


def seed(db: DBSession, force: bool = False) -> None:
    """Insert seed cards. If force is True, clear existing cards first."""
    if force:
        db.execute(delete(Card))
        db.commit()
    else:
        existing = db.scalars(select(Card)).first()
        if existing:
            log.info("Cards table already has data — checking if 7 decks are missing...")
            has_understand = db.scalars(select(Card).where(Card.phase == CardPhase.UNDERSTAND.value)).first()
            if has_understand:
                log.info("7-deck cards already seeded — skipping.")
                return

    cards = [
        Card(phase=phase, order_in_phase=order, question_text=question, translations=translations, fos_type=fos_type)
        for phase, order, question, fos_type, translations in CARDS
    ]
    db.add_all(cards)
    db.commit()
    log.info(f"Seeded {len(cards)} cards successfully.")


if __name__ == "__main__":
    engine = get_engine()
    log.info("Creating tables (if they don't exist) and seeding cards…")
    Base.metadata.create_all(bind=engine)
    SessionLocal = get_session_local()
    with SessionLocal() as db:
        seed(db, force=True)
    log.info("Done.")

