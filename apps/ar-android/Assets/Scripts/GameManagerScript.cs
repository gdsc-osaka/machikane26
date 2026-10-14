using UnityEngine;

public class GameManagerScript : MonoBehaviour
{
    GamePhaseManager gamePhaseManager;
    [SerializeField]
    ButtonGamePhaseManager buttonGamePhaseManager;
    
    [SerializeField]
    ARContentsManager arContentsManager;
    [SerializeField]
    TrackingImagesManager trackingImagesManager;

    [SerializeField]
    UIManager uiManager;
    
    void Start()
    {
        gamePhaseManager = new GamePhaseManager(this);
        buttonGamePhaseManager.Init(this);
        uiManager.Init(this);
        arContentsManager.Init(this, trackingImagesManager);

        arContentsManager.OnMarkerAngleUpdated += HandleMarkerAngleUpdated;
    }

    private void OnDestroy()
    {
        if (arContentsManager != null)
        {
            arContentsManager.OnMarkerAngleUpdated -= HandleMarkerAngleUpdated;
        }
    }

    private void HandleMarkerAngleUpdated(MarkerAngleData data)
    {
        if (uiManager != null)
        {
            uiManager.UpdateAngleDisplay(data);
        }
    }

    // Receive Event: UNKNOWN_SIGNAL_RECEIVED
    public void OnUnknownSignalReceived()
    {
        ;
    }

    // Receive Event: INTERFERENCE_CLEARED
    public void OnInterferenceCleared()
    {
        ;
    }

    // Receive Event: 不明
    public void OnSectionIncorrect()
    {
        ;
    }

    // Receive Event: 不明
    public void OnSectionCorrect()
    {
        ;
    }

    // Receive Event: FINAL_TRANSMISSION
    public void OnFinalTransmission()
    {
        ;
    }

    // Receive Event: SESSION_RESET
    public void OnSessionReset()
    {
        ;
    }

    public void OnObservationPointObserved(/* Point */)
    {
        ;
    }

    public void OnSectionObserved(/* Section */)
    {
        ;
    }
}
