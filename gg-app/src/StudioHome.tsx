import { HomeLead } from "./HomeLead";
import { HomeView } from "./HomeView";
import { Icon } from "./Icon";
import { Pill } from "./settings-ui";
import type { UpdateInfo } from "./update";
import type { useSetupReady } from "./useSetupReady";
import "./StudioHome.css";

interface Props {
  readonly appUpdate: UpdateInfo;
  readonly setup: ReturnType<typeof useSetupReady>;
  readonly onProviders: () => void;
  readonly onFolder: () => void;
  readonly onOpen: () => void;
  readonly onCreate: () => void;
}

export function StudioHome({
  appUpdate,
  setup,
  onProviders,
  onFolder,
  onOpen,
  onCreate,
}: Props): React.ReactElement {
  return (
    <HomeView heading="Welcome home" greeting="code">
      {setup.checked &&
        (!setup.folderSet ? (
          <>
            <p>Choose where GG should look for projects.</p>
            <Pill primary onClick={onFolder}>
              Choose folder
            </Pill>
          </>
        ) : !setup.providerConnected ? (
          <>
            <p>Connect a provider or a local model to start a session.</p>
            <Pill primary onClick={onProviders}>
              Connect AI
            </Pill>
          </>
        ) : (
          <div className="home-actions">
            <Pill primary onClick={onOpen}>
              <Icon name="folder" />
              Open a project
            </Pill>
            <Pill onClick={onCreate}>
              <Icon name="plus" />
              New project
            </Pill>
          </div>
        ))}
      <div className="home-updates">
        <HomeLead appUpdate={appUpdate} />
      </div>
    </HomeView>
  );
}
