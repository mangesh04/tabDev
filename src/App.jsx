import { useRef, useState } from "react";
import './App.css';
import WidgetManager from './components/widget_manager';
import BuildWidget from './components/build_widget';
import MainContainer from './components/mainContainer';

function App() {
  const [popup, changePopup] = useState("WidgetManager");
  const isGuest = useRef(true);
  const apiConfig = useRef({});
  const apiKey = useRef("");
  const [isEdit, setIsEdit] = useState(false);

  return (
    <MainContainer>
      {popup === "WidgetManager" && <WidgetManager changePopup={changePopup} setIsEdit={setIsEdit} />}
      {popup === "BuildWidget" && <BuildWidget changePopup={changePopup} apiKey={apiKey}
        apiConfig={apiConfig} isGuest={isGuest} isEdit={isEdit} setIsEdit={setIsEdit} />}
    </MainContainer>
  );
}

export default App;
