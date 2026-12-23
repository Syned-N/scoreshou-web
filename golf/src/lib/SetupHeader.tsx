import Avatar from "./Avatar";
import { Keeper } from "./brand";

type Props = {
  title: string;
  flow: "round" | "profile";
  step?: 1 | 2 | 3;
  name?: string;
};

export default function SetupHeader({ title, flow, step, name }: Props) {
  const round = flow === "round";
  const labels = round ? ["Course", "Players", "Games"] : ["Name", "Distance", "Done"];
  return (
    <div className="setup-header">
      <div className="setup-view">
        <div className="setup-caption">
          {name !== undefined && <Avatar name={name} />}
          <strong>{title}</strong>
        </div>
        <Keeper mood={round ? "curious" : "content"} size={round ? 132 : 112} />
      </div>
      {step && (
        <ol className="setup-progress" aria-label={`Step ${step} of 3`}>
          {labels.map((label, i) => (
            <li key={label} aria-current={i + 1 === step ? "step" : undefined}>
              <span aria-hidden="true">{i + 1 < step ? "✓" : i + 1}</span>{label}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
