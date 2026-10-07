using UnityEngine;

public class GamePhaseManager
{
    GameManagerScript gameManager;

    public GamePhaseManager(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;
    }

    // Send Event: FILTER_CHANGED
    public void OnFilterChanged(/* Filter */)
    {
        ;
    }

    // Send Event: STAR_PATTERN_OBSERVED
    public void OnStarPatternObserved()
    {
        ;
    }

    // Send Event: SECTION_OBSERVED
    public void OnSectionObserved(/* Section */)
    {
        ;
    }

    // Send Event: FINAL_SIGNAL_DECODED
    public void OnFinalSignalDecorded()
    {
        ;
    }
}
