import WidgetList from "./widget_list";
import Button from "./button";
import { useEffect } from "react";

function WidgetManager({ changePopup, setIsEdit }) {
    useEffect(() => {
        setIsEdit(false);
    }, [setIsEdit])
    return (
        <>

            <div className="text-2xl font-medium text-zinc-800 dark:text-zinc-300">Widgets</div>

            <Button buttonText="build widget" onClick={() => changePopup("BuildWidget")} />

            <WidgetList changePopup={changePopup} setIsEdit={setIsEdit} />

        </>
    );
}

export default WidgetManager;
