import type { RefObject } from 'react';
import { TOPIC_ICONS } from './CourseIcons';
import { fill, type Copy } from './i18n';
import { topicAges } from './levelAges';
import MenuCard from './MenuCard';
import MenuHeading from './MenuHeading';
import { subjectTopics, type Subject, type Topic } from './menuTree';
import { ignoreRepeatClick, tooSoonAfter } from './tapGuard';

/**
 * SCRUM-403: a subject's screen: its topics as cards like Home's (picture, name, one line) plus
 * the topic's age range ("5–7", from–to of its levels). Each card opens the topic's level menu.
 */
export default function SubjectChoice({
  t,
  subject,
  headingRef,
  onChoose,
  settleSince = null,
}: {
  t: Copy;
  subject: Subject;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onChoose: (topic: Topic, pointer: boolean) => void;
  /**
   * When a tap on a Home card opened this screen: taps within the settle time are that tap's
   * rest (a double tap must not open the topic card now under the finger). Keyboard activation
   * (detail 0) always works.
   */
  settleSince?: number | null;
}) {
  const tooSoon = (event: { detail: number }) =>
    event.detail > 0 && settleSince != null && tooSoonAfter(settleSince);
  const { name, line } = t.tree.subjects[subject];
  return (
    <section className={`selection course-choice-list subject-choice subject-${subject}-home`}>
      <MenuHeading
        eyebrow={name}
        title={t.tree.subjectChoose}
        intro={line}
        headingRef={headingRef}
      />
      <ul className="level-options course-options" aria-label={name}>
        {subjectTopics(subject).map((topic) => {
          const ages = topicAges(topic);
          return (
            <MenuCard
              key={topic}
              id={`topic-${topic}`}
              title={t.tree.topics[topic].name}
              detail={t.tree.topics[topic].line}
              Icon={TOPIC_ICONS[topic]}
              tag={ages && { shown: `${ages.from}–${ages.to}`, said: fill(t.levelAges, ages) }}
              onClick={(event) => {
                if (!ignoreRepeatClick(event, tooSoon(event))) onChoose(topic, event.detail > 0);
              }}
            />
          );
        })}
      </ul>
    </section>
  );
}
