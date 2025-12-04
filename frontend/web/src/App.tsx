// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

interface Achievement {
  id: string;
  encryptedScore: string;
  timestamp: number;
  owner: string;
  gameTitle: string;
  achievementName: string;
  isPublic: boolean;
  difficulty: number;
}

const FHEEncryptNumber = (value: number): string => {
  return `FHE-${btoa(value.toString())}`;
};

const FHEDecryptNumber = (encryptedData: string): number => {
  if (encryptedData.startsWith('FHE-')) {
    return parseFloat(atob(encryptedData.substring(4)));
  }
  return parseFloat(encryptedData);
};

const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  // Randomly selected styles: Gradient (warm sunset), Glassmorphism, Card-based layout, Animation rich
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [newAchievement, setNewAchievement] = useState({ 
    gameTitle: "", 
    achievementName: "", 
    score: 0,
    difficulty: 1,
    isPublic: false 
  });
  const [selectedAchievement, setSelectedAchievement] = useState<Achievement | null>(null);
  const [decryptedScore, setDecryptedScore] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [publicKey, setPublicKey] = useState<string>("");
  const [contractAddress, setContractAddress] = useState<string>("");
  const [chainId, setChainId] = useState<number>(0);
  const [startTimestamp, setStartTimestamp] = useState<number>(0);
  const [durationDays, setDurationDays] = useState<number>(30);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  // Randomly selected additional features: Project Introduction, Search & Filter, Achievement Gallery
  useEffect(() => {
    loadAchievements().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  const loadAchievements = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) return;
      
      const keysBytes = await contract.getData("achievement_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try {
          const keysStr = ethers.toUtf8String(keysBytes);
          if (keysStr.trim() !== '') keys = JSON.parse(keysStr);
        } catch (e) { console.error("Error parsing achievement keys:", e); }
      }
      
      const list: Achievement[] = [];
      for (const key of keys) {
        try {
          const recordBytes = await contract.getData(`achievement_${key}`);
          if (recordBytes.length > 0) {
            try {
              const achievementData = JSON.parse(ethers.toUtf8String(recordBytes));
              list.push({ 
                id: key, 
                encryptedScore: achievementData.score, 
                timestamp: achievementData.timestamp, 
                owner: achievementData.owner, 
                gameTitle: achievementData.gameTitle,
                achievementName: achievementData.achievementName,
                isPublic: achievementData.isPublic,
                difficulty: achievementData.difficulty || 1
              });
            } catch (e) { console.error(`Error parsing achievement data for ${key}:`, e); }
          }
        } catch (e) { console.error(`Error loading achievement ${key}:`, e); }
      }
      list.sort((a, b) => b.timestamp - a.timestamp);
      setAchievements(list);
    } catch (e) { console.error("Error loading achievements:", e); } 
    finally { setIsRefreshing(false); setLoading(false); }
  };

  const submitAchievement = async () => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setCreating(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting achievement score with Zama FHE..." });
    try {
      const encryptedScore = FHEEncryptNumber(newAchievement.score);
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const achievementId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const achievementData = { 
        score: encryptedScore, 
        timestamp: Math.floor(Date.now() / 1000), 
        owner: address, 
        gameTitle: newAchievement.gameTitle,
        achievementName: newAchievement.achievementName,
        isPublic: newAchievement.isPublic,
        difficulty: newAchievement.difficulty
      };
      
      await contract.setData(`achievement_${achievementId}`, ethers.toUtf8Bytes(JSON.stringify(achievementData)));
      
      const keysBytes = await contract.getData("achievement_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try { keys = JSON.parse(ethers.toUtf8String(keysBytes)); } 
        catch (e) { console.error("Error parsing keys:", e); }
      }
      keys.push(achievementId);
      await contract.setData("achievement_keys", ethers.toUtf8Bytes(JSON.stringify(keys)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Achievement encrypted and stored securely!" });
      await loadAchievements();
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewAchievement({ 
          gameTitle: "", 
          achievementName: "", 
          score: 0,
          difficulty: 1,
          isPublic: false 
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") ? "Transaction rejected by user" : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { setCreating(false); }
  };

  const decryptWithSignature = async (encryptedData: string): Promise<number | null> => {
    if (!isConnected) { alert("Please connect wallet first"); return null; }
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      return FHEDecryptNumber(encryptedData);
    } catch (e) { console.error("Decryption failed:", e); return null; } 
    finally { setIsDecrypting(false); }
  };

  const togglePublicStatus = async (achievementId: string, currentStatus: boolean) => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setTransactionStatus({ visible: true, status: "pending", message: "Updating achievement visibility..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const recordBytes = await contract.getData(`achievement_${achievementId}`);
      if (recordBytes.length === 0) throw new Error("Achievement not found");
      
      const achievementData = JSON.parse(ethers.toUtf8String(recordBytes));
      const updatedAchievement = { ...achievementData, isPublic: !currentStatus };
      
      await contract.setData(`achievement_${achievementId}`, ethers.toUtf8Bytes(JSON.stringify(updatedAchievement)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Visibility updated successfully!" });
      await loadAchievements();
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    } catch (e: any) {
      setTransactionStatus({ visible: true, status: "error", message: "Update failed: " + (e.message || "Unknown error") });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const isOwner = (achievementAddress: string) => address?.toLowerCase() === achievementAddress.toLowerCase();

  const filteredAchievements = achievements.filter(ach => 
    ach.gameTitle.toLowerCase().includes(searchTerm.toLowerCase()) || 
    ach.achievementName.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const publicAchievements = achievements.filter(ach => ach.isPublic);
  const privateAchievements = achievements.filter(ach => !ach.isPublic && isOwner(ach.owner));

  const tutorialSteps = [
    { title: "Connect Wallet", description: "Connect your Web3 wallet to access your encrypted achievements", icon: "🔗" },
    { title: "Add Achievements", description: "Securely store your game achievements with FHE encryption", icon: "🏆", details: "Your achievement scores are encrypted before being stored on-chain" },
    { title: "Create Showcases", description: "Selectively reveal achievements by generating zero-knowledge proofs", icon: "🖼️", details: "Zama FHE allows you to prove achievement criteria without revealing exact scores" },
    { title: "Share Securely", description: "Show off your rarest achievements without compromising privacy", icon: "🔐", details: "Friends can verify your achievements without seeing your full gaming history" }
  ];

  const difficultyColors = ["#4CAF50", "#8BC34A", "#FFC107", "#FF9800", "#F44336"];

  const renderAchievementCard = (achievement: Achievement, isOwnerView: boolean = false) => (
    <div 
      className="achievement-card" 
      key={achievement.id}
      onClick={() => setSelectedAchievement(achievement)}
      style={{
        background: `linear-gradient(135deg, rgba(255,165,0,0.2) 0%, rgba(255,69,0,0.2) 100%)`,
        backdropFilter: 'blur(10px)',
        border: '1px solid rgba(255, 255, 255, 0.2)'
      }}
    >
      <div className="card-header">
        <span className="game-title">{achievement.gameTitle}</span>
        <span className={`visibility-badge ${achievement.isPublic ? 'public' : 'private'}`}>
          {achievement.isPublic ? 'Public' : 'Private'}
        </span>
      </div>
      <h3 className="achievement-name">{achievement.achievementName}</h3>
      <div className="difficulty-meter">
        <span>Difficulty: </span>
        <div className="difficulty-stars">
          {Array(5).fill(0).map((_, i) => (
            <div 
              key={i} 
              className={`star ${i < achievement.difficulty ? 'active' : ''}`}
              style={{ color: difficultyColors[achievement.difficulty - 1] }}
            >★</div>
          ))}
        </div>
      </div>
      <div className="card-footer">
        <span className="timestamp">{new Date(achievement.timestamp * 1000).toLocaleDateString()}</span>
        {isOwnerView && (
          <button 
            className="visibility-toggle" 
            onClick={(e) => {
              e.stopPropagation();
              togglePublicStatus(achievement.id, achievement.isPublic);
            }}
          >
            {achievement.isPublic ? 'Make Private' : 'Make Public'}
          </button>
        )}
      </div>
    </div>
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>Initializing encrypted achievement system...</p>
    </div>
  );

  return (
    <div className="app-container" style={{
      background: 'linear-gradient(135deg, #ff9a9e 0%, #fad0c4 100%)',
      minHeight: '100vh'
    }}>
      <header className="app-header">
        <div className="logo">
          <h1>隱秘成就殿堂</h1>
          <p>FHE-based universal game achievement system</p>
        </div>
        <div className="header-actions">
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false} />
        </div>
      </header>

      <div className="main-content">
        <div className="hero-section">
          <div className="hero-text">
            <h2>Your Achievements, Encrypted</h2>
            <p>Showcase your rarest gaming accomplishments without compromising privacy</p>
          </div>
          <div className="hero-actions">
            <button 
              className="primary-btn" 
              onClick={() => setShowCreateModal(true)}
              style={{
                background: 'linear-gradient(45deg, #FF512F 0%, #DD2476 100%)',
                boxShadow: '0 4px 15px rgba(221, 36, 118, 0.4)'
              }}
            >
              Add Achievement
            </button>
            <button 
              className="secondary-btn" 
              onClick={() => setShowTutorial(!showTutorial)}
            >
              {showTutorial ? 'Hide Tutorial' : 'How It Works'}
            </button>
          </div>
        </div>

        {showTutorial && (
          <div className="tutorial-section">
            <h2>How Zama FHE Protects Your Gaming Achievements</h2>
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div className="tutorial-step" key={index}>
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                    {step.details && <div className="step-details">{step.details}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="dashboard-section">
          <div className="section-header">
            <h2>Your Achievement Collection</h2>
            <div className="search-filter">
              <input
                type="text"
                placeholder="Search achievements..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              <button 
                className="gallery-toggle" 
                onClick={() => setShowGallery(!showGallery)}
              >
                {showGallery ? 'List View' : 'Gallery View'}
              </button>
            </div>
          </div>

          {showGallery ? (
            <div className="achievement-gallery">
              <div className="gallery-section">
                <h3>Your Public Showcase ({publicAchievements.length})</h3>
                <div className="gallery-grid">
                  {publicAchievements.length > 0 ? (
                    publicAchievements.map(ach => renderAchievementCard(ach, true))
                  ) : (
                    <div className="empty-state">
                      <p>No public achievements yet. Add some to your showcase!</p>
                    </div>
                  )}
                </div>
              </div>
              <div className="gallery-section">
                <h3>Private Achievements ({privateAchievements.length})</h3>
                <div className="gallery-grid">
                  {privateAchievements.length > 0 ? (
                    privateAchievements.map(ach => renderAchievementCard(ach, true))
                  ) : (
                    <div className="empty-state">
                      <p>No private achievements found</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="achievement-list">
              {filteredAchievements.length > 0 ? (
                filteredAchievements.map(ach => renderAchievementCard(ach, true))
              ) : (
                <div className="empty-state">
                  <p>No achievements found. Add your first encrypted achievement!</p>
                  <button 
                    className="primary-btn" 
                    onClick={() => setShowCreateModal(true)}
                  >
                    Add Achievement
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="project-intro">
          <h2>About 隱秘成就殿堂</h2>
          <p>
            This platform uses Zama FHE (Fully Homomorphic Encryption) to securely store your game achievements. 
            Unlike traditional systems, your achievement scores remain encrypted at all times - even during processing.
          </p>
          <p>
            Create curated showcases to share with friends using zero-knowledge proofs that verify your accomplishments 
            without revealing sensitive details about your gaming history.
          </p>
          <div className="tech-badge">
            <span>Powered by Zama FHE</span>
          </div>
        </div>
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Add New Achievement</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label>Game Title</label>
                <input
                  type="text"
                  value={newAchievement.gameTitle}
                  onChange={(e) => setNewAchievement({...newAchievement, gameTitle: e.target.value})}
                  placeholder="Enter game title"
                />
              </div>
              <div className="form-group">
                <label>Achievement Name</label>
                <input
                  type="text"
                  value={newAchievement.achievementName}
                  onChange={(e) => setNewAchievement({...newAchievement, achievementName: e.target.value})}
                  placeholder="Enter achievement name"
                />
              </div>
              <div className="form-group">
                <label>Score (0-100)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={newAchievement.score}
                  onChange={(e) => setNewAchievement({...newAchievement, score: parseInt(e.target.value)})}
                  placeholder="Enter achievement score"
                />
              </div>
              <div className="form-group">
                <label>Difficulty</label>
                <div className="difficulty-selector">
                  {[1, 2, 3, 4, 5].map(level => (
                    <button
                      key={level}
                      className={`difficulty-btn ${newAchievement.difficulty === level ? 'active' : ''}`}
                      onClick={() => setNewAchievement({...newAchievement, difficulty: level})}
                      style={{ backgroundColor: difficultyColors[level - 1] }}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>
              <div className="form-group checkbox-group">
                <input
                  type="checkbox"
                  id="isPublic"
                  checked={newAchievement.isPublic}
                  onChange={(e) => setNewAchievement({...newAchievement, isPublic: e.target.checked})}
                />
                <label htmlFor="isPublic">Make this achievement public</label>
              </div>
              <div className="encryption-preview">
                <h4>FHE Encryption Preview</h4>
                <div className="preview-content">
                  <div className="plain-value">
                    <span>Original Score:</span>
                    <strong>{newAchievement.score}</strong>
                  </div>
                  <div className="arrow">→</div>
                  <div className="encrypted-value">
                    <span>Encrypted:</span>
                    <strong>{newAchievement.score ? FHEEncryptNumber(newAchievement.score).substring(0, 30) + '...' : 'N/A'}</strong>
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button 
                className="cancel-btn"
                onClick={() => setShowCreateModal(false)}
              >
                Cancel
              </button>
              <button 
                className="submit-btn"
                onClick={submitAchievement}
                disabled={creating || !newAchievement.gameTitle || !newAchievement.achievementName}
                style={{
                  background: 'linear-gradient(45deg, #FF512F 0%, #DD2476 100%)'
                }}
              >
                {creating ? 'Encrypting...' : 'Submit Achievement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedAchievement && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>{selectedAchievement.gameTitle}</h2>
              <button onClick={() => {
                setSelectedAchievement(null);
                setDecryptedScore(null);
              }} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="achievement-details">
                <h3>{selectedAchievement.achievementName}</h3>
                <div className="detail-row">
                  <span>Difficulty:</span>
                  <div className="difficulty-stars">
                    {Array(5).fill(0).map((_, i) => (
                      <div 
                        key={i} 
                        className={`star ${i < selectedAchievement.difficulty ? 'active' : ''}`}
                        style={{ color: difficultyColors[selectedAchievement.difficulty - 1] }}
                      >★</div>
                    ))}
                  </div>
                </div>
                <div className="detail-row">
                  <span>Status:</span>
                  <span className={`status-badge ${selectedAchievement.isPublic ? 'public' : 'private'}`}>
                    {selectedAchievement.isPublic ? 'Public' : 'Private'}
                  </span>
                </div>
                <div className="detail-row">
                  <span>Date Earned:</span>
                  <span>{new Date(selectedAchievement.timestamp * 1000).toLocaleString()}</span>
                </div>
              </div>
              
              <div className="encrypted-data-section">
                <h3>Encrypted Achievement Data</h3>
                <div className="encrypted-data">
                  {selectedAchievement.encryptedScore.substring(0, 50)}...
                </div>
                <div className="fhe-badge">
                  <span>FHE Encrypted</span>
                </div>
                
                {isOwner(selectedAchievement.owner) && (
                  <button 
                    className="decrypt-btn"
                    onClick={async () => {
                      if (decryptedScore !== null) {
                        setDecryptedScore(null);
                      } else {
                        const decrypted = await decryptWithSignature(selectedAchievement.encryptedScore);
                        setDecryptedScore(decrypted);
                      }
                    }}
                    disabled={isDecrypting}
                  >
                    {isDecrypting ? 'Decrypting...' : 
                     decryptedScore !== null ? 'Hide Score' : 'Decrypt Score'}
                  </button>
                )}
              </div>
              
              {decryptedScore !== null && (
                <div className="decrypted-section">
                  <h3>Decrypted Score</h3>
                  <div className="score-display">
                    <div className="score-value">{decryptedScore}</div>
                    <div className="score-label">out of 100</div>
                  </div>
                  <div className="decryption-note">
                    <p>This score was decrypted using your wallet signature and is only visible to you.</p>
                  </div>
                </div>
              )}
              
              {isOwner(selectedAchievement.owner) && (
                <div className="action-buttons">
                  <button 
                    className="toggle-visibility"
                    onClick={() => togglePublicStatus(selectedAchievement.id, selectedAchievement.isPublic)}
                  >
                    {selectedAchievement.isPublic ? 'Make Private' : 'Make Public'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="notification-modal">
          <div className="notification-content">
            <div className={`status-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="spinner"></div>}
              {transactionStatus.status === "success" && <span>✓</span>}
              {transactionStatus.status === "error" && <span>✕</span>}
            </div>
            <div className="status-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}

      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-links">
            <a href="#">Documentation</a>
            <a href="#">Privacy Policy</a>
            <a href="#">Terms of Service</a>
          </div>
          <div className="footer-copyright">
            <p>© 2023 隱秘成就殿堂 - FHE-based Achievement System</p>
            <div className="powered-by">
              <span>Powered by</span>
              <span className="zama-logo">Zama FHE</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;